/**
 * The development learner: an Auth implementation for phases 4 and 5, before accounts exist.
 *
 * Every call is authorized as one fixed learner (`dev-learner`, role user, never admin), with
 * or without a cookie. At start it creates that learner's row through LearnerDirectory, so
 * progress, drafts and settings use the same tables and foreign keys as real accounts.
 *
 * It refuses to exist in production twice over:
 *   - this constructor takes the app environment and fails the Layer for "production";
 *   - the configuration rejects AUTH_MODE=dev-learner together with APP_ENV=production
 *     before any Layer is built (packages/infra/src/config.ts).
 * It never grants "admin" or "account": account pages do not exist in this mode, and the
 * Accounts service is not provided at all.
 */
import { Principal } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Schema } from "effect"
import { Authorized } from "./authorized.ts"
import { LearnerDirectory } from "./ports.ts"
import { Auth, Forbidden } from "./services.ts"

export class DevLearnerRefused extends Schema.TaggedError<DevLearnerRefused>()("DevLearnerRefused", {
  reason: Schema.Literal("production"),
}) {}

const learner = { username: "dev-learner", displayName: "Development learner" } as const

export const DevLearnerAuthLive = (
  appEnv: "production" | "development",
): Layer.Layer<Auth, DevLearnerRefused, LearnerDirectory> =>
  Layer.effect(
    Auth,
    Effect.gen(function* () {
      if (appEnv === "production") return yield* new DevLearnerRefused({ reason: "production" })
      const userId = yield* LearnerDirectory.use((directory) => directory.ensure(learner))
      const principal = new Principal({ ...learner, userId, role: "user", method: "password" })
      return Auth.of({
        authorize: (_session, capability) =>
          capability === "learn" || capability === "compile"
            ? Effect.map(Clock.currentTimeMillis, (now) => Authorized.grant(principal, capability, now))
            : Effect.fail(new Forbidden({ need: capability })),
        whoami: () => Effect.succeed(Option.some({ ...learner, admin: "no" })),
      })
    }),
  )
