import { Effect, Schema } from "effect"
import { contentDigest } from "../digest.ts"
import { codeBlocksIn, Doc } from "../doc.ts"
import { StepId } from "../ids.ts"
import { defineStepKind, earliest, Markdown, StepMinutes, Timestamp } from "./kind.ts"

/**
 * Explainer: prose plus directives (runnable and editable code, callouts, diagrams).
 * Complete on Continue. Content edits never invalidate it: there is nothing to re-verify.
 * Running embedded code is not evidence. It is practice, not completion.
 */
const fields = <B extends Schema.Top>(body: B) => ({ id: StepId, title: Schema.NonEmptyString, body })

export const Explainer = defineStepKind({
  tag: "explainer",
  usualMinutes: 2,
  authoring: Schema.TaggedStruct("explainer", { ...fields(Markdown), minutes: StepMinutes }),
  step: Schema.TaggedStruct("explainer", { ...fields(Doc), minutes: StepMinutes }),
  view: Schema.TaggedStruct("explainer", fields(Doc)),
  toView: ({ _tag, id, title, body }) => ({ _tag, id, title, body }),
  evidence: Schema.TaggedStruct("Continue", {}),
  state: Schema.Struct({ continuedAt: Schema.NullOr(Timestamp) }),
  initial: { continuedAt: null },
  feedback: Schema.Struct({}),
  apply: (_step, state, _evidence, now) =>
    Effect.succeed({ state: { continuedAt: earliest(state.continuedAt, now) }, feedback: {} }),
  recall: () => [],
  status: (_step, state) =>
    state.continuedAt === null ? { _tag: "NotStarted" } : { _tag: "Completed", at: state.continuedAt, assisted: false },
  fingerprint: () => contentDigest("explainer/1"),
  codeBlocks: (step) => codeBlocksIn(step.body),
  // Code blocks in `body` are verified generically by the CLI (their expectation must hold).
  verify: () => Effect.succeed([]),
})
