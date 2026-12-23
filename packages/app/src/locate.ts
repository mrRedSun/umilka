/** Finding content by id, for both services. */
import {
  type Catalog,
  type Course,
  type CourseId,
  ExecutionRefused,
  type SourceFiles,
  type Step,
  type StepId,
  sourcePolicyProblems,
  type Technology,
} from "@workspace/domain"
import { Effect } from "effect"
import { NotFound } from "./services.ts"

export const locateStep = (catalog: Catalog, courseId: CourseId, stepId: StepId) => {
  const index = catalog.get(courseId)
  const location = index?.steps.get(stepId)
  return index === undefined || location === undefined
    ? Effect.fail(new NotFound({ what: "step" }))
    : Effect.succeed({ course: index.course, step: location.step })
}

type ExerciseStep = Extract<Step, { readonly _tag: "exercise" }>

/** Drafts and check runs exist for exercises only. */
export const locateExercise = (
  catalog: Catalog,
  courseId: CourseId,
  stepId: StepId,
): Effect.Effect<{ readonly course: Course; readonly step: ExerciseStep }, NotFound> =>
  Effect.flatMap(locateStep(catalog, courseId, stepId), ({ course, step }) =>
    step._tag === "exercise" ? Effect.succeed({ course, step }) : Effect.fail(new NotFound({ what: "exercise" })),
  )

/** A learner's files against the technology's limits. The browser checks the same before it sends them. */
export const admitSource = (technology: Technology, files: SourceFiles): Effect.Effect<void, ExecutionRefused> => {
  const problems = sourcePolicyProblems(technology.source, files)
  return problems.length === 0
    ? Effect.void
    : Effect.fail(new ExecutionRefused({ reason: "source-policy", detail: problems.join("; "), retryAfterMs: null }))
}
