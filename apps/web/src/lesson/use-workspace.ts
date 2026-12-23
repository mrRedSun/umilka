/** The learner's files and editor for one exercise, kept for the life of the page. */
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import type { Draft } from "@workspace/app"
import { type CourseId, exerciseWorkspace, type ViewOf } from "@workspace/domain"
import { Effect, Scope } from "effect"
import { Atom, AtomRegistry } from "effect/reactivity"
import { use, useEffect, useState } from "react"
import { EditorSession } from "../editor/session.ts"
import { ask } from "../lib/atoms.ts"
import { useVisitor } from "../lib/visitor.ts"
import { SaveDraft } from "../server/contracts.ts"
import { saveDraft } from "../server/functions.ts"
import { crashBuffer } from "./storage.ts"
import { makeWorkspace, type Snapshot, type Workspace } from "./workspace.ts"

type ExerciseView = ViewOf<"exercise">

interface Desk {
  readonly workspace: Workspace
  readonly session: EditorSession
  /** The authored files it was made for. New content means a new desk, from the crash buffer. */
  readonly content: string
}

/** In the browser only: on the server this would be shared between learners. */
const desks = new Map<string, Desk>()

const deskFor = (
  registry: AtomRegistry.AtomRegistry,
  username: string,
  courseId: CourseId,
  view: ExerciseView,
  draft: Draft | null,
): Desk => {
  const key = `${username}/${courseId}/${view.id}`
  const content = JSON.stringify([view.starter, view.readonly])
  const existing = desks.get(key)
  if (existing?.content === content) return existing
  const workspace = Effect.runSync(
    makeWorkspace({
      starter: view.starter,
      draft,
      reconcile: (saved) => exerciseWorkspace(view, saved),
      buffer: crashBuffer(username, courseId, view.id),
      save: (files) => ask(saveDraft, SaveDraft, { courseId, stepId: view.id, files }),
    }).pipe(
      Effect.provideService(AtomRegistry.AtomRegistry, registry),
      // Never closed: the page's end is its end.
      Effect.provideService(Scope.Scope, Scope.makeUnsafe()),
    ),
  )
  const session = new EditorSession()
  session.save = async () => {
    await Effect.runPromise(workspace.flush)
    const { save } = workspace.snapshot()
    if (save._tag === "Refused") return save.detail
    return save._tag === "Retrying" ? "the server cannot be reached. Trying again." : null
  }
  const desk = { workspace, session, content }
  desks.set(key, desk)
  return desk
}

export interface ExerciseWorkspace {
  /** Null on the server and until the browser has looked at its crash buffer. */
  readonly desk: Pick<Desk, "workspace" | "session"> | null
  readonly snapshot: Snapshot
}

export const useWorkspace = (courseId: CourseId, view: ExerciseView, draft: Draft | null): ExerciseWorkspace => {
  const [desk, setDesk] = useState<Desk | null>(null)
  const username = useVisitor().learner?.username ?? ""
  const registry = use(RegistryContext)
  useEffect(
    () => setDesk(deskFor(registry, username, courseId, view, draft)),
    [registry, username, courseId, view, draft],
  )

  // What the server rendered: the saved draft or the starter, before the crash buffer has a say.
  const [initial] = useState(() =>
    Atom.make<Snapshot>({
      files: exerciseWorkspace(view, draft?.files ?? null),
      backup: null,
      save: { _tag: "Saved" },
      replaced: 0,
    }),
  )
  const snapshot = useAtomValue(desk?.workspace.state ?? initial)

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
