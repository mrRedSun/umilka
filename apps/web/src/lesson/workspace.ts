/**
 * A learner's files for one exercise: what is in the editor, what the server has, and the crash
 * buffer between them. An Effect program with its effects passed in, so tests can lose networks,
 * close tabs and move the clock. React reads it through `subscribe` and `snapshot`.
 *
 * Every change goes to the crash buffer in browser storage at once, and to the server one second
 * after typing stops, or immediately before a Run or a Check.
 */
import type { Draft } from "@workspace/app"
import { type SourceFiles, SourceFiles as SourceFilesSchema } from "@workspace/domain"
import { Clock, Deferred, Duration, Effect, FiberHandle, Option, Schedule, Schema, Semaphore } from "effect"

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

/** Everything but a refusal is worth trying again. */
export type SaveProblem = { readonly _tag: "ExecutionRefused"; readonly detail: string } | { readonly _tag: string }

const isRefusal = (problem: SaveProblem): problem is Extract<SaveProblem, { detail: string }> =>
  problem._tag === "ExecutionRefused"

export type SaveState =
  | { readonly _tag: "Saved" }
  | { readonly _tag: "Unsaved" }
  | { readonly _tag: "Retrying" }
  | { readonly _tag: "Refused"; readonly detail: string }

export interface WorkspaceOptions {
  readonly starter: SourceFiles
  readonly draft: Draft | null
  /** Drops files the exercise lost and puts readonly ones back (domain: exerciseWorkspace). */
  readonly reconcile: (saved: SourceFiles) => SourceFiles
  readonly buffer: BufferStore
  readonly save: (files: SourceFiles) => Effect.Effect<Pick<Draft, "savedAt">, SaveProblem>
}

export interface Snapshot {
  readonly files: SourceFiles
  readonly backup: SourceFiles | null
  readonly save: SaveState
  /** Counts replacements from outside the editor, which then has to load the files again. */
  readonly replaced: number
}

const untilTypingStops = Duration.seconds(1)
const pauses = [2, 5, 15, 30].map(Duration.seconds)
const everMoreSlowly = Schedule.forever.pipe(
  Schedule.modifyDelay(({ output }) => Effect.succeed(pauses[Math.min(output, pauses.length - 1)] ?? Duration.zero)),
)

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

export interface Workspace {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => Snapshot
  /** The learner typed. */
  readonly edit: (files: SourceFiles) => void
  /** Something other than typing puts new files in the editor. What was there can come back. */
  readonly replace: (files: SourceFiles) => void
  readonly restore: () => void
  /** Saves now when there is something to save. Ends when the server has answered. */
  readonly flush: Effect.Effect<void>
  /** Whether closing the page now would leave work that only this browser has. */
  readonly unsaved: () => boolean
}

/** It saves for as long as its scope is open. */
export const makeWorkspace = Effect.fnUntraced(function* ({
  draft,
  starter,
  reconcile,
  buffer,
  save,
}: WorkspaceOptions) {
  const clock = yield* Clock.Clock
  /** One plan to save at a time: a new one takes the place of the one before. */
  const plan = yield* FiberHandle.makeRuntime<never>()
  /** One save at a time, so an old one can never land after a new one. */
  const oneAtATime = yield* Semaphore.make(1)

  const buffered = Option.getOrNull(decodeBuffer(buffer.read()))
  const from = newest(draft, buffered)
  const files =
    from === "buffer" && buffered !== null
      ? reconcile(buffered.files)
      : from === "draft" && draft !== null
        ? reconcile(draft.files)
        : starter
  let state: Snapshot = { files, backup: buffered?.backup ?? null, save: { _tag: "Saved" }, replaced: 0 }
  const listeners = new Set<() => void>()
  const snapshot = () => state
  const set = (change: Partial<Snapshot>) => {
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  }

  let base = draft?.savedAt ?? null
  /** Counts changes, so a save knows whether anything happened while it was under way. */
  let version = 0
  let savedVersion = 0

  const remember = (saved: boolean) => {
    const { files, backup } = snapshot()
    buffer.write(encodeBuffer({ files, backup, at: clock.currentTimeMillisUnsafe(), base, saved }))
  }

  const saveOnce = Effect.suspend(() => {
    if (version === savedVersion) return Effect.void
    const sent = version
    return save(snapshot().files).pipe(
      Effect.tap(({ savedAt }) =>
        Effect.sync(() => {
          base = savedAt
          savedVersion = sent
          // Changes made meanwhile are still unsaved, and have a plan of their own.
          remember(sent === version)
          if (sent === version) set({ save: { _tag: "Saved" } })
        }),
      ),
      Effect.tapError((problem) =>
        Effect.sync(() => {
          if (sent !== version) return
          set({ save: isRefusal(problem) ? { _tag: "Refused", detail: problem.detail } : { _tag: "Retrying" } })
        }),
      ),
    )
    // Only the pauses can be cut short. A save that is under way ends, or a later one could overtake it.
  }).pipe(oneAtATime.withPermits(1), Effect.uninterruptible)

  const saveAfter = (pause: Duration.Duration, answered?: Deferred.Deferred<void>) => {
    const tell = answered === undefined ? Effect.void : Deferred.succeed(answered, undefined)
    plan(
      saveOnce.pipe(
        Effect.ensuring(tell),
        // The next change may fix a refusal. Asking again with the same files would not.
        Effect.retry({ schedule: everMoreSlowly, while: (problem) => !isRefusal(problem) }),
        Effect.ignore,
        Effect.delay(pause),
        // Also when another plan took its place before it began.
        Effect.ensuring(tell),
      ),
    )
  }

  const change = (next: Partial<Snapshot>) => {
    version += 1
    set({ ...next, save: { _tag: "Unsaved" } })
    remember(false)
    saveAfter(untilTypingStops)
  }

  if (from === "buffer") {
    version = 1
    set({ save: { _tag: "Unsaved" } })
    saveAfter(Duration.zero)
  }

  const workspace: Workspace = {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot,
    edit: (files) => change({ files }),
    replace: (files) => change({ files, backup: snapshot().files, replaced: snapshot().replaced + 1 }),
    restore: () => {
      const { backup, replaced } = snapshot()
      if (backup !== null) change({ files: reconcile(backup), backup: null, replaced: replaced + 1 })
    },
    flush: Effect.gen(function* () {
      if (version === savedVersion) return
      const answered = yield* Deferred.make<void>()
      saveAfter(Duration.zero, answered)
      yield* Deferred.await(answered)
    }),
    unsaved: () => version !== savedVersion,
  }
  return workspace
})
