/** The learner's files and editor for one exercise, kept for the life of the page. */
import type { Draft } from "@workspace/app"
import { type CourseId, exerciseWorkspace, refuseSource, type SourcePolicy, type ViewOf } from "@workspace/domain"
import { Effect, Exit, Scope } from "effect"
import { useEffect, useState, useSyncExternalStore } from "react"
import { EditorSession } from "../editor/session.ts"
import { ask } from "../lib/ask.ts"
import { inputRefusedWords } from "../lib/call-failed.ts"
import { useVisitor } from "../lib/visitor.ts"
import { SaveDraft } from "../server/contracts.ts"
import { saveDraft } from "../server/functions.ts"
import { crashBuffer } from "./storage.ts"
import { usePureTechnology } from "./technology.tsx"
import { makeWorkspace, type SaveProblem, type Snapshot, type Workspace, type WorkspaceOptions } from "./workspace.ts"

type ExerciseView = ViewOf<"exercise">

interface Desk {
  readonly workspace: Workspace
  readonly session: EditorSession
  /** Open for as long as the desk saves. */
  readonly scope: Scope.Closeable
  /** The authored files it was made for. New content means a new desk, from the crash buffer. */
  readonly content: string
}

/** In the browser only: on the server this would be shared between learners. */
const desks = new Map<string, Desk>()

const lost: SaveProblem = { _tag: "Lost" }

/** What the server would refuse is not sent. */
const saveTo =
  (courseId: CourseId, { id: stepId }: ExerciseView, policy: SourcePolicy): WorkspaceOptions["save"] =>
  (files) => {
    const refusal = refuseSource(policy, files)
    if (refusal !== null) return Effect.fail({ _tag: "Refused", detail: refusal.detail })
    return Effect.mapError(ask(saveDraft, SaveDraft, { courseId, stepId, files }), (error): SaveProblem => {
      switch (error._tag) {
        case "ExecutionRefused":
          return { _tag: "Refused", detail: error.detail }
        case "InputRefused":
          return { _tag: "Refused", detail: inputRefusedWords }
        case "CallFailed":
        case "Forbidden":
        case "NotFound":
        // They can sign in again in another tab.
        case "Unauthenticated":
          return lost
      }
    })
  }

const deskFor = (
  username: string,
  courseId: CourseId,
  view: ExerciseView,
  draft: Draft | null,
  policy: SourcePolicy,
): Desk => {
  const key = `${username}/${courseId}/${view.id}`
  const content = JSON.stringify([view.starter, view.readonly])
  const existing = desks.get(key)
  if (existing?.content === content) {
    if (draft !== null) Effect.runFork(existing.workspace.offer(draft))
    return existing
  }
  // What it still had to save is in the crash buffer, for the new one to send.
  if (existing !== undefined) Effect.runFork(Scope.close(existing.scope, Exit.void))
  const scope = Scope.makeUnsafe()
  const workspace = Effect.runSync(
    makeWorkspace({
      starter: view.starter,
      draft,
      reconcile: (saved) => exerciseWorkspace(view, saved),
      buffer: crashBuffer(username, courseId, view.id),
      save: saveTo(courseId, view, policy),
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  )
  const session = new EditorSession()
  session.save = async () => {
    await Effect.runPromise(workspace.flush)
    const { save } = workspace.snapshot()
    if (save._tag === "Refused") return save.detail
    return save._tag === "Retrying" ? "the server cannot be reached. Trying again." : null
  }
  const desk = { workspace, session, scope, content }
  desks.set(key, desk)
  return desk
}

const nothing = () => () => {}

export interface ExerciseWorkspace {
  /** Null on the server and until the browser has looked at its crash buffer. */
  readonly desk: Pick<Desk, "workspace" | "session"> | null
  readonly snapshot: Snapshot
}

export const useWorkspace = (courseId: CourseId, view: ExerciseView, draft: Draft | null): ExerciseWorkspace => {
  const [desk, setDesk] = useState<Desk | null>(null)
  const username = useVisitor().learner?.username ?? ""
  const { source: policy } = usePureTechnology()
  useEffect(() => setDesk(deskFor(username, courseId, view, draft, policy)), [username, courseId, view, draft, policy])

  // What the server rendered: the saved draft or the starter, before the crash buffer has a say.
  const [initial] = useState<Snapshot>(() => ({
    files: exerciseWorkspace(view, draft?.files ?? null),
    backup: null,
    save: { _tag: "Saved" },
    buffered: true,
    replaced: 0,
  }))
  const snapshot = useSyncExternalStore(
    desk?.workspace.subscribe ?? nothing,
    desk?.workspace.snapshot ?? (() => initial),
    () => initial,
  )

  useEffect(() => {
    if (desk === null) return
    const guard = (event: BeforeUnloadEvent) => {
      if (desk.workspace.unsaved()) event.preventDefault()
    }
    window.addEventListener("beforeunload", guard)
    return () => {
      window.removeEventListener("beforeunload", guard)
      Effect.runFork(desk.workspace.flush)
    }
  }, [desk])

  return { desk, snapshot }
}
