/** The learner's files and editor for one exercise, kept for the life of the page. */
import type { Draft } from "@workspace/app"
import { type CourseId, exerciseWorkspace, type SourceFiles, type StepId, type ViewOf } from "@workspace/domain"
import { useEffect, useState, useSyncExternalStore } from "react"
import { EditorSession } from "../editor/session.ts"
import { useVisitor } from "../lib/visitor.ts"
import { call } from "../server/call.ts"
import { SaveDraft } from "../server/contracts.ts"
import { saveDraft } from "../server/functions.ts"
import { crashBuffer } from "./storage.ts"
import { type SaveResult, type Snapshot, Workspace } from "./workspace.ts"

type ExerciseView = ViewOf<"exercise">

interface Desk {
  readonly workspace: Workspace
  readonly session: EditorSession
  /** The authored files it was made for. New content means a new desk, from the crash buffer. */
  readonly content: string
}

/** In the browser only: on the server this would be shared between learners. */
const desks = new Map<string, Desk>()

const save =
  (courseId: CourseId, stepId: StepId) =>
  async (files: SourceFiles): Promise<SaveResult> => {
    const result = await call(saveDraft, SaveDraft, { courseId, stepId, files })
    if (result.ok) return { _tag: "Saved", savedAt: result.value.savedAt }
    return result.error._tag === "ExecutionRefused"
      ? { _tag: "Refused", detail: result.error.detail }
      : { _tag: "Failed" }
  }

const deskFor = (username: string, courseId: CourseId, view: ExerciseView, draft: Draft | null): Desk => {
  const key = `${username}/${courseId}/${view.id}`
  const content = JSON.stringify([view.starter, view.readonly])
  const existing = desks.get(key)
  if (existing?.content === content) return existing
  const workspace = new Workspace({
    starter: view.starter,
    draft,
    reconcile: (saved) => exerciseWorkspace(view, saved),
    buffer: crashBuffer(username, courseId, view.id),
    save: save(courseId, view.id),
    now: Date.now,
  })
  const session = new EditorSession()
  session.save = async () => {
    await workspace.flush()
    const { save } = workspace.snapshot()
    if (save._tag === "Refused") return save.detail
    return save._tag === "Retrying" ? "the server cannot be reached. Trying again." : null
  }
  const desk = { workspace, session, content }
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
  useEffect(() => setDesk(deskFor(username, courseId, view, draft)), [username, courseId, view, draft])

  // What the server rendered: the saved draft or the starter, before the crash buffer has a say.
  const [initial] = useState<Snapshot>(() => ({
    files: exerciseWorkspace(view, draft?.files ?? null),
    backup: null,
    save: { _tag: "Saved" },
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
      if (desk.workspace.unsaved) event.preventDefault()
    }
    window.addEventListener("beforeunload", guard)
    return () => {
      window.removeEventListener("beforeunload", guard)
      void desk.workspace.flush()
    }
  }, [desk])

  return { desk, snapshot }
}
