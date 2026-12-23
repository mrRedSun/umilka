/**
 * A learner's files for one exercise: what is in the editor, what the server has, and the crash
 * buffer between them. Plain TypeScript with its effects passed in, so tests can lose networks
 * and close tabs.
 *
 * Every change goes to the crash buffer in browser storage at once, and to the server one second
 * after typing stops, or immediately before a Run or a Check.
 */
import { MutationObserver, type QueryClient } from "@tanstack/react-query"
import type { Draft } from "@workspace/app"
import { type SourceFiles, SourceFiles as SourceFilesSchema } from "@workspace/domain"
import { Option, Schema } from "effect"

/** The files as they were before something replaced them, for "Restore my code". */
const Backup = Schema.NullOr(SourceFilesSchema)

const Buffered = Schema.fromJsonString(
  Schema.Struct({
    files: SourceFilesSchema,
    backup: Backup,
    /** The browser's clock at the last change. */
    at: Schema.Int,
    /** `savedAt` of the server's draft these files grew from; null when there was none. */
    base: Schema.NullOr(Schema.Int),
    /** Whether the server has them already. */
    saved: Schema.Boolean,
  }),
)
type Buffered = typeof Buffered.Type

export interface BufferStore {
  readonly read: () => string | null
  readonly write: (text: string) => void
}

/** What `save` rejects with. Everything but a refusal is worth trying again. */
export type SaveProblem = { readonly _tag: "ExecutionRefused"; readonly detail: string } | { readonly _tag: string }

const isRefusal = (problem: SaveProblem): problem is Extract<SaveProblem, { detail: string }> =>
  problem._tag === "ExecutionRefused"

export type SaveState =
  | { readonly _tag: "Saved" }
  | { readonly _tag: "Unsaved" }
  | { readonly _tag: "Retrying" }
  | { readonly _tag: "Refused"; readonly detail: string }

interface Change {
  readonly files: SourceFiles
  readonly version: number
}

export interface WorkspaceOptions {
  readonly starter: SourceFiles
  readonly draft: Draft | null
  /** Drops files the exercise lost and puts readonly ones back (domain: exerciseWorkspace). */
  readonly reconcile: (saved: SourceFiles) => SourceFiles
  readonly buffer: BufferStore
  /** Rejects with a SaveProblem. */
  readonly save: (files: SourceFiles) => Promise<Pick<Draft, "savedAt">>
  readonly client: QueryClient
  /** Of this exercise and learner. Saves with the same one never run at the same time. */
  readonly scope: string
  readonly now: () => number
}

export interface Snapshot {
  readonly files: SourceFiles
  readonly backup: SourceFiles | null
  readonly save: SaveState
  /** Counts replacements from outside the editor, which then has to load the files again. */
  readonly replaced: number
}

const debounceMs = 1_000
const retryMs = [2_000, 5_000, 15_000, 30_000]

const decodeBuffer = Schema.decodeUnknownOption(Buffered)
const encodeBuffer = Schema.encodeSync(Buffered)

/**
 * The newer of the two. Unsaved changes that grew from the server's current draft are newer by
 * construction. When the server has moved on (another device), the clocks decide.
 */
export const newest = (draft: Draft | null, buffered: Buffered | null): "draft" | "buffer" | "starter" => {
  if (buffered === null || buffered.saved) return draft === null ? "starter" : "draft"
  if (draft === null || buffered.base === draft.savedAt) return "buffer"
  return buffered.at > draft.savedAt ? "buffer" : "draft"
}

export class Workspace {
  readonly #options: WorkspaceOptions
  readonly #listeners = new Set<() => void>()
  #snapshot: Snapshot
  #base: number | null
  #timer: ReturnType<typeof setTimeout> | undefined
  readonly #saver: MutationObserver<void, SaveProblem, Change>
  /** Counts changes, so a save knows whether anything happened while it was under way. */
  #version = 0
  #savedVersion = 0
  #failures = 0

  constructor(options: WorkspaceOptions) {
    this.#options = options
    const { draft, starter, reconcile, buffer } = options
    const buffered = Option.getOrNull(decodeBuffer(buffer.read()))
    const from = newest(draft, buffered)
    this.#base = draft?.savedAt ?? null
    const files =
      from === "buffer" && buffered !== null
        ? reconcile(buffered.files)
        : from === "draft" && draft !== null
          ? reconcile(draft.files)
          : starter
    this.#snapshot = { files, backup: buffered?.backup ?? null, save: { _tag: "Saved" }, replaced: 0 }
    // No `retry` here: a mutation that waits for its next try cannot be woken by an edit or by `:w`, and
    // it stops trying while the tab is in the background (test/query-limits.test.ts).
    this.#saver = new MutationObserver(options.client, {
      mutationKey: ["SaveDraft"],
      scope: { id: options.scope },
      mutationFn: (change) => this.#send(change),
    })
    if (from === "buffer") {
      this.#version = 1
      this.#set({ save: { _tag: "Unsaved" } })
      this.#schedule(0)
    }
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  readonly snapshot = (): Snapshot => this.#snapshot

  /** The learner typed. */
  edit(files: SourceFiles): void {
    this.#change({ files })
  }

  /** Something other than typing puts new files in the editor. What was there can come back. */
  replace(files: SourceFiles): void {
    this.#change({ files, backup: this.#snapshot.files, replaced: this.#snapshot.replaced + 1 })
  }

  restore(): void {
    const { backup, replaced } = this.#snapshot
    if (backup !== null) this.#change({ files: this.#options.reconcile(backup), backup: null, replaced: replaced + 1 })
  }

  /** Saves now when there is something to save. Resolves when the server has answered. */
  async flush(): Promise<void> {
    clearTimeout(this.#timer)
    if (!this.unsaved) return
    // Taken now: a mutation starts a moment after it is asked for, and the learner may type meanwhile.
    const change = { files: this.#snapshot.files, version: this.#version }
    await this.#saver.mutate(change).catch((problem: SaveProblem) => this.#failed(change.version, problem))
  }

  /** Whether closing the page now would leave work that only this browser has. */
  get unsaved(): boolean {
    return this.#version !== this.#savedVersion
  }

  #set(change: Partial<Snapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change }
    for (const listener of this.#listeners) listener()
  }

  #change(change: Partial<Snapshot>): void {
    this.#version += 1
    this.#failures = 0
    this.#set({ ...change, save: { _tag: "Unsaved" } })
    this.#remember(false)
    this.#schedule(debounceMs)
  }

  #remember(saved: boolean): void {
    const { files, backup } = this.#snapshot
    const { buffer, now } = this.#options
    buffer.write(encodeBuffer({ files, backup, at: now(), base: this.#base, saved }))
  }

  #schedule(ms: number): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush(), ms)
  }

  async #send({ files, version }: Change): Promise<void> {
    // It waited for the save before it, which had the same files.
    if (version === this.#savedVersion) return
    const { savedAt } = await this.#options.save(files)
    this.#base = savedAt
    this.#savedVersion = version
    this.#failures = 0
    // Changes made meanwhile are still unsaved, and their timer is running.
    this.#remember(version === this.#version)
    if (version === this.#version) this.#set({ save: { _tag: "Saved" } })
  }

  #failed(version: number, problem: SaveProblem): void {
    if (isRefusal(problem)) {
      // The next change may fix it. Asking again with the same files would not.
      if (version === this.#version) this.#set({ save: { _tag: "Refused", detail: problem.detail } })
      return
    }
    if (version === this.#version) this.#set({ save: { _tag: "Retrying" } })
    const wait = retryMs[Math.min(this.#failures, retryMs.length - 1)] ?? 0
    this.#failures += 1
    this.#schedule(wait)
  }
}
