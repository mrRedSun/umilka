/**
 * The step-kind registry: the ONLY list of kinds. Everything else derives from it.
 * A new kind (Video, see docs/DESIGN.md) is one line here; tsc then demands its renderer in
 * apps/web/src/steps/index.ts.
 */
import { type Effect, Schema } from "effect"
import type { Digest } from "../ids.ts"
import { Exercise } from "./exercise.ts"
import { Explainer } from "./explainer.ts"
import type {
  AnyStepKind,
  CheckTickets,
  CourseTechnology,
  EvidenceRejected,
  KindStatus,
  MarkdownCompiler,
  StepKind,
  Wire,
} from "./kind.ts"
import { Quiz } from "./quiz.ts"

export const stepKinds = {
  explainer: Explainer,
  exercise: Exercise,
  quiz: Quiz,
} as const satisfies Record<string, AnyStepKind>

export type StepKindTag = keyof typeof stepKinds
type K<T extends StepKindTag> = (typeof stepKinds)[T]

export type AuthoredOf<T extends StepKindTag> = K<T> extends StepKind<any, infer A, any, any, any, any> ? A : never
export type ViewOf<T extends StepKindTag> = K<T> extends StepKind<any, any, infer V, any, any, any> ? V : never
export type EvidenceOf<T extends StepKindTag> = K<T> extends StepKind<any, any, any, infer E, any, any> ? E : never
export type FeedbackOf<T extends StepKindTag> = K<T> extends StepKind<any, any, any, any, any, infer F> ? F : never

/** A compiled step of any kind (server only: may contain solutions and answer keys). */
export type Step = { [T in StepKindTag]: AuthoredOf<T> }[StepKindTag]
/** A browser-safe step of any kind. */
export type StepView = { [T in StepKindTag]: ViewOf<T> }[StepKindTag]

/** Content CLI entry: decodes a normalized raw step by its `_tag` and compiles it. */
export const StepAuthoring: Schema.Decoder<Step, MarkdownCompiler | CourseTechnology> = Schema.Union(
  Object.values(stepKinds).map((k) => k.authoring),
) as any // erasure cast; the members are exactly the registry

/** Catalog bundle entry: a compiled step of any kind. Decoded by the server at boot. */
export const StepSchema: Wire<Step> = Schema.Union(Object.values(stepKinds).map((k) => k.step)) as any // same erasure

/** What the browser receives for a step of any kind. */
export const StepViewSchema: Wire<StepView> = Schema.Union(Object.values(stepKinds).map((k) => k.view)) as any // same erasure

export class MalformedEvidence extends Schema.TaggedError<MalformedEvidence>()("MalformedEvidence", {
  issue: Schema.String,
}) {}

/**
 * Kind-erased behaviour for generic layers. JSON in, JSON out; all decoding happens inside,
 * so the app never touches a kind's State/Evidence/Feedback types and cannot mix them up.
 */
export interface StepBehavior {
  readonly toView: (step: Step) => StepView
  readonly fingerprint: (step: Step) => Digest
  /** Undecodable stored state (a kind changed its state schema incompatibly) reads as `initial`
   *  and is reported via the returned flag so the app can log it. Never throws. */
  readonly status: (step: Step, stateJson: unknown) => { readonly status: KindStatus; readonly stateCorrupt: boolean }
  readonly apply: (
    step: Step,
    stateJson: unknown,
    evidenceJson: unknown,
    now: number,
  ) => Effect.Effect<
    { readonly stateJson: unknown; readonly feedbackJson: unknown; readonly status: KindStatus },
    EvidenceRejected | MalformedEvidence,
    CheckTickets
  >
}

export const behaviorOf = (step: Step): StepBehavior => {
  // TODO: const kind = stepKinds[step._tag]; wrap with Schema.decodeUnknownEffect(kind.evidence),
  //       Schema.decodeUnknownOption(kind.state) (fallback kind.initial), kind.apply, kind.status.
  throw new Error("not implemented")
}
