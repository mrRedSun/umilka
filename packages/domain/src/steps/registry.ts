/**
 * The step-kind registry: the ONLY list of kinds. Everything else derives from it.
 * A new kind (Video, see docs/DESIGN.md) is one line here; tsc then demands its renderer in
 * apps/web/src/steps/index.ts.
 */
import { Schema } from "effect"
import { Exercise } from "./exercise.ts"
import { Explainer } from "./explainer.ts"
import type { CourseTechnology, MarkdownCompiler, StepBehavior, Wire } from "./kind.ts"
import { Quiz } from "./quiz.ts"

export const stepKinds = {
  explainer: Explainer,
  exercise: Exercise,
  quiz: Quiz,
} as const

export type StepKindTag = keyof typeof stepKinds
type Kinds = typeof stepKinds

export type AuthoredOf<T extends StepKindTag> = Kinds[T]["step"]["Type"]
export type ViewOf<T extends StepKindTag> = Kinds[T]["view"]["Type"]
export type EvidenceOf<T extends StepKindTag> = Kinds[T]["evidence"]["Type"]
export type FeedbackOf<T extends StepKindTag> = Kinds[T]["feedback"]["Type"]

/** A compiled step of any kind (server only: may contain solutions and answer keys). */
export type Step = AuthoredOf<StepKindTag>
/** A browser-safe step of any kind. */
export type StepView = ViewOf<StepKindTag>

const kinds = Object.values(stepKinds)

/** The tag alone, for lists that name steps without their content. */
export const StepKindName: Schema.Codec<StepKindTag> = Schema.Literals(kinds.map(({ tag }) => tag))

/** Content CLI entry: decodes a normalized raw step by its `_tag` and compiles it. */
export const StepAuthoring: Schema.Decoder<Step, MarkdownCompiler | CourseTechnology> = Schema.Union(
  kinds.map((kind) => kind.authoring),
)

/** Catalog bundle entry: a compiled step of any kind. Decoded by the server at boot. */
export const StepSchema: Wire<Step> = Schema.Union(kinds.map((kind) => kind.step))

/** What the browser receives for a step of any kind. */
export const StepViewSchema: Wire<StepView> = Schema.Union(kinds.map((kind) => kind.view))

/** Ties each registry key to the kind of that tag: a kind filed under another key does not compile. */
const binders: {
  readonly [T in StepKindTag]: { readonly tag: T; readonly bind: (step: AuthoredOf<T>) => StepBehavior<ViewOf<T>> }
} = stepKinds

const bindTagged = <T extends StepKindTag>(step: AuthoredOf<T> & { readonly _tag: T }): StepBehavior<StepView> =>
  binders[step._tag].bind(step)

/** The step's behaviour with its kind erased: the only way generic layers touch a step. */
export const behaviorOf = (step: Step): StepBehavior<StepView> => bindTagged(step)
