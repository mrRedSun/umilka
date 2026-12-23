/** A lesson's data and what the learner does to it. One atom has the one copy of it. */
import { RegistryContext, useAtomSuspense, useAtomValue } from "@effect/atom-react"
import type { LessonPage, RecordResult, StepSlot } from "@workspace/app"
import type { CourseId, LessonId, StepId, StepStatus } from "@workspace/domain"
import { Effect } from "effect"
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity"
import { use, useCallback } from "react"
import { answerOf, ask } from "../lib/atoms.ts"
import { GetLesson, RecordEvidence } from "../server/contracts.ts"
import { getLesson, recordEvidence } from "../server/functions.ts"
import type { StepHostProps } from "../steps/index.tsx"
import { foreseen } from "../steps/types.ts"

type Recorded = Awaited<ReturnType<StepHostProps["record"]>>

export interface Lesson {
  readonly page: LessonPage
  readonly statusOf: (slot: StepSlot) => StepStatus
  /** Every piece of feedback the learner was given, encoded, oldest first. A step they come back to shows it. */
  readonly recallOf: (slot: StepSlot) => ReadonlyArray<unknown>
  readonly record: (stepId: StepId, evidence: unknown) => Promise<Recorded>
}

export interface LessonAddress {
  readonly courseId: CourseId
  readonly lessonId: LessonId
}

const lessonAtom = Atom.family((address: LessonAddress) =>
  Atom.writable(Atom.make(ask(getLesson, GetLesson, address)).read, (context, page: LessonPage) =>
    context.setSelf(AsyncResult.success(page)),
  ).pipe(
    Atom.serializable({
      key: `lesson/${address.courseId}/${address.lessonId}`,
      schema: answerOf(GetLesson),
      // Without this the browser asks again for what came with the page.
      skipInitialRun: true,
    }),
    // A link the pointer rests on loads its lesson before there is a component to hold it.
    Atom.setIdleTTL("5 minutes"),
  ),
)

/** The step whose evidence is on its way. */
const hopedAtom = Atom.family((_: LessonAddress) => Atom.make<StepId | null>(null))

/** For the loader. The atom does not ask by itself, so that leaving interrupts this. */
export const loadLesson = (address: LessonAddress) =>
  Effect.tap(ask(getLesson, GetLesson, address), (page) => Atom.set(lessonAtom(address), page))

const failed = (message: string) => Effect.succeed<Recorded>({ ok: false, message })

const withAnswer = (page: LessonPage, stepId: StepId, { status, feedback }: RecordResult): LessonPage => ({
  ...page,
  steps: page.steps.map((slot) =>
    slot.view.id === stepId ? { ...slot, status, recall: [...slot.recall, feedback] } : slot,
  ),
})

/** Not an `Atom.fn`: a second one would abort the first, and so would leaving the page. */
const recordStep = (
  address: LessonAddress,
  stepId: StepId,
  evidence: unknown,
): Effect.Effect<Recorded, never, AtomRegistry.AtomRegistry> =>
  Effect.gen(function* () {
    yield* Atom.set(hopedAtom(address), stepId)
    const answer = yield* ask(recordEvidence, RecordEvidence, { courseId: address.courseId, stepId, evidence })
    const page = AsyncResult.value(yield* Atom.get(lessonAtom(address)))
    if (page._tag === "Some") yield* Atom.set(lessonAtom(address), withAnswer(page.value, stepId, answer))
    return { ok: true, ...answer } as const
  }).pipe(
    Effect.catchTags({
      EvidenceRejected: ({ reason }) =>
        reason === "no-ticket"
          ? failed("Your progress was not saved. Try again.")
          : // The content changed while the page was open.
            Effect.andThen(
              Effect.ignore(loadLesson(address)),
              failed("This step has just changed, so it was loaded again. Your code is kept. Try once more."),
            ),
      CallFailed: ({ status }) =>
        failed(
          status === null
            ? "Your progress was not saved: the server cannot be reached. Try again."
            : "Your progress was not saved. Try again.",
        ),
      Unauthenticated: () => failed("Your progress was not saved: you are signed out. Sign in, then do this again."),
      NotFound: () => failed("Your progress was not saved. Try again."),
      Forbidden: () => failed("Your progress was not saved. Try again."),
      MalformedEvidence: () => failed("Your progress was not saved. Try again."),
    }),
    // A failure takes back what was shown; after an answer the lesson itself says it.
    Effect.ensuring(Atom.set(hopedAtom(address), null)),
  )

export const useLesson = (address: LessonAddress): Lesson => {
  const registry = use(RegistryContext)
  const { value: page } = useAtomSuspense(lessonAtom(address))
  const hoped = useAtomValue(hopedAtom(address))
  const record = useCallback(
    (stepId: StepId, evidence: unknown) =>
      Effect.runPromise(
        Effect.provideService(recordStep(address, stepId, evidence), AtomRegistry.AtomRegistry, registry),
      ),
    [address, registry],
  )
  return {
    page,
    statusOf: (slot) => (slot.view.id === hoped ? foreseen(slot.view) : null) ?? slot.status,
    recallOf: (slot) => slot.recall,
    record,
  }
}
