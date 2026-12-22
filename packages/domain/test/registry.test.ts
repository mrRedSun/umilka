/** The registry is the only list of kinds: everything derived from it covers all of them. */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { Exit, Schema } from "effect"
import { behaviorOf, type Step, type StepKindTag, StepSchema, StepViewSchema, stepKinds } from "../src/index.ts"
import { exercise, explainer, kindCases, quiz } from "./fixtures.ts"

const tags = Object.keys(stepKinds)
const samples: ReadonlyArray<Step> = [explainer, exercise, quiz]

describe("registry", () => {
  it("files every kind under its own tag", () => {
    for (const [key, kind] of Object.entries(stepKinds)) expect(kind.tag).toBe(key)
  })

  it("has law cases and a sample for every kind", () => {
    expect(Object.keys(kindCases).sort()).toEqual([...tags].sort())
    expect(samples.map((step) => step._tag).sort()).toEqual([...tags].sort())
  })

  it("reaches every kind's behaviour, bundle schema and view schema", () => {
    for (const step of samples) {
      const view = behaviorOf(step).view()
      expect(view).toMatchObject({ _tag: step._tag, id: step.id, title: step.title })
      expect(Schema.is(StepSchema)(step)).toBe(true)
      expect(Schema.is(StepViewSchema)(view)).toBe(true)
    }
  })

  it("refuses a kind that is not registered", () => {
    const video = { ...explainer, _tag: "video" }
    expect(Exit.isFailure(Schema.decodeUnknownExit(StepSchema)(video))).toBe(true)
    expect(Exit.isFailure(Schema.decodeUnknownExit(StepViewSchema)(video))).toBe(true)
  })

  it("makes a missing kind a compile error in maps keyed by it", () => {
    // The renderer map in apps/web has this shape.
    type Renderers = { readonly [T in StepKindTag]: string }
    expectTypeOf<Step["_tag"]>().toEqualTypeOf<StepKindTag>()
    // @ts-expect-error quiz is missing
    const incomplete: Renderers = { explainer: "", exercise: "" }
    expect(Object.keys(incomplete)).not.toHaveLength(tags.length)
  })
})
