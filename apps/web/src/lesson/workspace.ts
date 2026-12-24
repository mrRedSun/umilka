/**
 * A learner's files for one exercise: what is in the editor, what the server has, and the crash
 * buffer between them. An Effect program with its effects passed in, so tests can lose networks,
 * close tabs and move the clock. React reads it through `subscribe` and `snapshot`.
 *
 * Every change goes to the crash buffer in browser storage at once, and to the server one second
 * after typing stops, or immediately before a Run or a Check.
 */
import type { Draft } from "@workspace/app"
import { type SourceFiles, TypedFiles } from "@workspace/domain"
import { Clock, Deferred, Duration, Effect, FiberHandle, Option, Schedule, Schema, Semaphore } from "effect"

const Buffered = Schema.fromJsonString(
  Schema.Struct({
    // Of any size: what is too large for the server is still the learner's work.
    files: TypedFiles,
    /** The files as they were before something replaced them, for "Restore my code". */
    backup: Schema.NullOr(TypedFiles),
    /** Whether `backup` lost to `files` and restoring it keeps `files` in its place. Older buffers do not say. */
    rivals: Schema.optionalKey(Schema.Boolean),
    /** The browser's clock at the last change. */
    at: Schema.Int,
    /** `savedAt` of the server's draft these files grew from; null when there was none. */
    base: Schema.NullOr(Schema.Int),
    /** Whether the server has them already. */
    saved: Schema.Boolean,
  }),
)

export interface BufferStore {
  readonly read: () => string | null
  /** Whether it was kept: browser storage can be full or blocked. */
  readonly write: (text: string) => boolean
}

/** What to do after a save that failed. save-problem.ts decides which it is. */
export type SaveProblem =
  /** No answer, or one that may be another next time: the same files are sent again by themselves. */
  | { readonly _tag: "Retrying"; readonly signedOut: boolean }
  /** The server will not take these files, whatever we do. `detail` says why. Others are sent. */
  | { readonly _tag: "Refused"; readonly detail: string }
  /** The server takes no files here, whatever they are. Nothing is sent until the exercise is opened again. */
  | { readonly _tag: "Stopped"; readonly words: string }

export type SaveState = { readonly _tag: "Saved" } | { readonly _tag: "Unsaved" } | SaveProblem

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
  /** Whether the crash buffer has the last change. */
  readonly buffered: boolean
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

/** Both have the files of one exercise, so the same paths. */
export const sameFiles = (a: SourceFiles, b: SourceFiles): boolean =>
  Object.entries(b).every(([path, text]) => Object.entries(a).some(([p, t]) => p === path && t === text))

export interface Workspace {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => Snapshot
  /** The learner typed. */
  readonly edit: (files: SourceFiles) => void
  /** Something other than typing puts new files in the editor. What was there can come back. */
  readonly replace: (files: SourceFiles) => void
  readonly restore: () => void
  /** The server's draft was loaded again. It counts when another tab or device saved it after this page did. */
  readonly offer: (draft: Draft) => Effect.Effect<void>
  /** The exercise was opened again. If saving had stopped, it is tried once more. */
  readonly resume: () => void
  /** Saves now when there is something to save. Ends when these files, or newer ones, have an answer. */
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
  const unsent = buffered !== null && !buffered.saved ? buffered : null
  let state: Snapshot = {
    files: unsent !== null ? reconcile(unsent.files) : draft !== null ? reconcile(draft.files) : starter,
    backup: buffered?.backup ?? null,
    save: { _tag: unsent === null ? "Saved" : "Unsaved" },
    buffered: true,
    replaced: 0,
  }
  const listeners = new Set<() => void>()
  const set = (change: Partial<Snapshot>) => {
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  }

  let base = unsent !== null ? unsent.base : (draft?.savedAt ?? null)
  let changedAt = unsent?.at ?? 0
  let rivals = buffered?.rivals ?? false
  /** Counts changes, so a save knows whether anything happened while it was under way. */
  let version = unsent === null ? 0 : 1
  let savedVersion = 0
  /** Asking again with files that were refused would change nothing. */
  let refusedVersion: number | null = null
  /** Nor would any other files. */
  let stopped: SaveProblem | null = null
  /** What was sent and may be sent again. The server may have it all the same. */
  let unanswered: SourceFiles | null = null

  let closed = false
  const remember = () => {
    // The buffer belongs to whoever opened it after this.
    if (closed) return
    const { files, backup } = state
    const saved = version === savedVersion
    const kept = buffer.write(encodeBuffer({ files, backup, rivals, at: changedAt, base, saved }))
    if (kept !== state.buffered) set({ buffered: kept })
  }

  /** Everybody who waits for an answer about the files as they were at this version. */
  let waiting: ReadonlyArray<{ readonly version: number; readonly answered: Deferred.Deferred<void> }> = []
  const answer = (upTo: number) => {
    const done = waiting.filter(({ version }) => version <= upTo)
    waiting = waiting.filter(({ version }) => version > upTo)
    for (const { answered } of done) Deferred.doneUnsafe(answered, Effect.void)
  }
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true
      answer(version)
    }),
  )

  const settle = (sent: number, outcome: SaveState) => {
    if (sent === version) set({ save: outcome })
    answer(sent)
  }
  // It reads the files when its turn has come, so what waited is never old.
  const saveOnce = Effect.suspend(() => {
    const sent = version
    if (stopped !== null || sent === savedVersion || sent === refusedVersion) return Effect.sync(() => answer(sent))
    const { files } = state
    return Effect.matchEffect(save(files), {
      onSuccess: ({ savedAt }) =>
        Effect.sync(() => {
          base = savedAt
          savedVersion = sent
          unanswered = null
          // Changes made meanwhile are still unsaved, and have a plan of their own.
          remember()
          settle(sent, { _tag: "Saved" })
        }),
      onFailure: (problem) =>
        Effect.suspend(() => {
          switch (problem._tag) {
            case "Retrying":
              unanswered = files
              settle(sent, problem)
              return Effect.fail(problem)
            case "Refused":
              refusedVersion = sent
              settle(sent, problem)
              return Effect.void
            case "Stopped":
              stopped = problem
              // For what was typed meanwhile too.
              settle(version, problem)
              return Effect.void
          }
        }),
    })
    // A save that is under way ends, or a later one could overtake it. The wait for its turn can be cut short.
  }).pipe(Effect.uninterruptible, oneAtATime.withPermits(1))

  const saveAfter = (pause: Duration.Duration) =>
    plan(saveOnce.pipe(Effect.retry(everMoreSlowly), Effect.ignore, Effect.delay(pause)))

  const change = (next: Partial<Snapshot>) => {
    version += 1
    changedAt = clock.currentTimeMillisUnsafe()
    set({ ...next, save: stopped ?? { _tag: "Unsaved" } })
    remember()
    // Whoever waits for an answer does not wait for the learner to stop typing.
    saveAfter(waiting.length > 0 ? Duration.zero : untilTypingStops)
  }

  /** Takes the server's draft, or keeps what is here. Nothing that only one side has is lost by it. */
  const take = (offered: Draft) => {
    // Loaded before our last save, or that save itself.
    if (base !== null && offered.savedAt <= base) return
    base = offered.savedAt
    const { files } = state
    const theirs = reconcile(offered.files)
    const unsaved = version !== savedVersion
    if (sameFiles(theirs, files)) {
      savedVersion = version
      set({ save: { _tag: "Saved" } })
    } else if (!unsaved) {
      // As on a page that is loaded again. The other side began with what was saved here.
      set({ files: theirs, replaced: state.replaced + 1 })
    } else if (unanswered !== null && sameFiles(theirs, unanswered)) {
      // Our own, from before the learner went on typing.
    } else if (changedAt > offered.savedAt) {
      // Both sides have something new, and the clocks decide.
      rivals = true
      set({ backup: theirs })
    } else {
      rivals = true
      savedVersion = version
      set({ files: theirs, backup: files, save: { _tag: "Saved" }, replaced: state.replaced + 1 })
    }
    remember()
    if (version === savedVersion) answer(version)
  }

  if (unsent !== null) {
    if (draft !== null) take(draft)
    saveAfter(Duration.zero)
  }

  const workspace: Workspace = {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    edit: (files) => change({ files }),
    replace: (files) => {
      rivals = false
      change({ files, backup: state.files, replaced: state.replaced + 1 })
    },
    restore: () => {
      const { files, backup, replaced } = state
      if (backup !== null) change({ files: reconcile(backup), backup: rivals ? files : null, replaced: replaced + 1 })
    },
    // After a save that is under way: its answer says whether the draft is our own.
    offer: (draft) => oneAtATime.withPermits(1)(Effect.sync(() => take(draft))),
    resume: () => {
      if (stopped === null) return
      stopped = null
      if (version === savedVersion) return
      set({ save: { _tag: "Unsaved" } })
      saveAfter(Duration.zero)
    },
    flush: Effect.suspend(() => {
      if (closed || version === savedVersion) return Effect.void
      const answered = Deferred.makeUnsafe<void>()
      waiting = [...waiting, { version, answered }]
      saveAfter(Duration.zero)
      return Deferred.await(answered)
    }),
    unsaved: () => version !== savedVersion,
  }
  return workspace
})
