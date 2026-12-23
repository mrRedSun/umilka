import { describe, expect, it } from "@effect/vitest"
import { Auth, DevLearnerAuthLive, LearnerDirectory } from "@workspace/app"
import { UserId } from "@workspace/domain"
import { Effect, Exit, Layer, Option, Redacted } from "effect"
import { makeApp } from "./support.ts"

describe("DevLearnerAuthLive", () => {
  it.effect("is one learner, with or without a cookie, who may learn and compile only", () =>
    Effect.gen(function* () {
      const { authorize, whoami } = yield* Auth
      const one = yield* authorize(Option.none(), "learn")
      const two = yield* authorize(Option.some(Redacted.make("anything")), "compile")
      expect(one.userId).toBe(two.userId)
      expect([one.capability, two.capability]).toEqual(["learn", "compile"])
      expect(one.principal.canAdmin(false)).toBe(false)
      for (const need of ["account", "admin"] as const) {
        expect(yield* Effect.flip(authorize(Option.none(), need))).toMatchObject({ _tag: "Forbidden", need })
      }
      expect(yield* whoami(Option.none())).toEqual(
        Option.some({ username: "dev-learner", displayName: "Development learner", admin: "no" }),
      )
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("refuses production itself, whatever the configuration let through", () =>
    Effect.gen(function* () {
      let asked = false
      const Directory = Layer.succeed(LearnerDirectory, {
        ensure: () =>
          Effect.sync(() => {
            asked = true
            return UserId.make("0".repeat(26))
          }),
      })
      const boot = Auth.use(Effect.succeed).pipe(
        Effect.provide(DevLearnerAuthLive("production").pipe(Layer.provide(Directory))),
      )
      const exit = yield* Effect.exit(boot)
      expect(Exit.isFailure(exit) && String(exit.cause)).toContain("DevLearnerRefused")
      expect(asked).toBe(false)
    }),
  )
})
