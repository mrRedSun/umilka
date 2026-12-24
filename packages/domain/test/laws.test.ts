/** The laws every step kind promises (steps/kind.ts), over arbitrary steps, states and evidence. */
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Exit, Schema } from "effect"
import {
  behaviorOf,
  CheckTickets,
  type Step,
  type StepKindTag,
  StepSchema,
  StepViewSchema,
  stepKinds,
  type Wire,
} from "../src/index.ts"
import { kindCases, type Timed, ticketsFor } from "./fixtures.ts"

type Fold = Effect.Effect<{ readonly state: unknown; readonly accepted: number }>

/**
 * Folds evidence into a state. Rejected evidence leaves the state alone, as in the app. The tickets are
 * made once for a step, because they need its fingerprint.
 */
const folding = (step: Step) => {
  const tickets = ticketsFor(step)
  return (start: unknown, evidence: ReadonlyArray<Timed>): Fold =>
    Effect.gen(function* () {
      let state = start
      let accepted = 0
      for (const { evidence: json, at } of evidence) {
        const exit = yield* Effect.exit(behaviorOf(step).apply(state, json, at))
        if (Exit.isFailure(exit)) continue
        expect(exit.value.stateCorrupt).toBe(false)
        state = JSON.parse(JSON.stringify(exit.value.stateJson))
        accepted += 1
      }
      return { state, accepted }
    }).pipe(Effect.provideService(CheckTickets, tickets))
}

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

/** Encoding, JSON and decoding lose nothing. Compared as JSON, where -0 is 0. */
const expectStable = <A>(schema: Wire<A>, value: A) => {
  const stored = json(Schema.encodeSync(schema)(value))
  expect(json(Schema.encodeSync(schema)(Schema.decodeUnknownSync(schema)(stored)))).toEqual(stored)
  expect(stored).toEqual(json(value))
}

const describeKind = <T extends StepKindTag>(tag: T) => {
  const { steps, evidence } = kindCases[tag]
  const kind = stepKinds[tag]

  /** A step, a state a learner may be in (nothing, anything decodable), and evidence that fits. */
  const scenario = (count: number) =>
    Arbitrary.flatMap(steps, (step) =>
      Arbitrary.all({
        step: Arbitrary.Constant(step),
        start: Arbitrary.map(
          Arbitrary.all({ fresh: Arbitrary.schema(Schema.Boolean), state: Arbitrary.schema(kind.state) }),
          ({ fresh, state }) => (fresh ? undefined : json(state)),
        ),
        evidence: Arbitrary.array(evidence(step), { minLength: count, maxLength: count }),
      }),
    )

  describe(tag, () => {
    it.effect.prop("applying evidence again, now or later, changes nothing", { s: scenario(1) }, ({ s }) =>
      Effect.gen(function* () {
        const again = s.evidence.map(({ evidence: e, at }) => ({ evidence: e, at: at + 7 }))
        const fold = folding(s.step)
        const once = yield* fold(s.start, s.evidence)
        expect((yield* fold(once.state, s.evidence)).state).toEqual(once.state)
        expect((yield* fold(once.state, again)).state).toEqual(once.state)
      }),
    )

    it.effect.prop("evidence accepted in both orders gives one state", { s: scenario(2) }, ({ s }) =>
      Effect.gen(function* () {
        const fold = folding(s.step)
        const forward = yield* fold(s.start, s.evidence)
        const backward = yield* fold(s.start, [...s.evidence].reverse())
        if (forward.accepted === 2 && backward.accepted === 2) expect(backward.state).toEqual(forward.state)
      }),
    )

    it.effect.prop("no evidence takes a completion away", { s: scenario(12) }, ({ s }) =>
      Effect.gen(function* () {
        const fold = folding(s.step)
        let state = s.start
        let completed = false
        for (const next of s.evidence) {
          state = (yield* fold(state, [next])).state
          const { status } = behaviorOf(s.step).status(state)
          if (completed) expect(status._tag).toBe("Completed")
          completed = status._tag === "Completed"
        }
      }),
    )

    it.prop("steps and views survive the bundle and the wire", { step: steps }, ({ step }) => {
      expectStable(StepSchema, step)
      expectStable(StepViewSchema, behaviorOf(step).view())
    })

    it.prop("evidence survives the wire", { evidence: kind.evidence }, (v) => expectStable(kind.evidence, v.evidence))
    it.prop("state survives the database", { state: kind.state }, (v) => expectStable(kind.state, v.state))
    it.prop("feedback survives the wire", { feedback: kind.feedback }, (v) => expectStable(kind.feedback, v.feedback))
  })
}

describeKind("explainer")
describeKind("exercise")
describeKind("quiz")
