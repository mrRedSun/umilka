/**
 * The development learner: an Auth implementation for phases 3 to 5, before accounts exist.
 *
 * Every call is authorized as one fixed learner (`dev-learner`, role user, never admin), with
 * or without a cookie. On first use it creates that learner's row through AccountStore, so
 * progress, drafts and settings use the same tables and foreign keys as real accounts.
 *
 * It refuses to exist in production twice over:
 *   - this constructor takes the app environment and fails the Layer for "production";
 *   - the configuration rejects AUTH_MODE=dev-learner together with APP_ENV=production
 *     before any Layer is built (packages/infra/src/config.ts).
 * It never grants "admin" or "account": account pages do not exist in this mode, and the
 * Accounts service is not provided at all.
 */
import { Effect, Layer, Schema } from "effect"
import type { LearnerDirectory } from "./ports.ts"
import { Auth } from "./services.ts"

export class DevLearnerRefused extends Schema.TaggedError<DevLearnerRefused>()("DevLearnerRefused", {
  reason: Schema.Literal("production"),
}) {}

export const DevLearnerAuthLive = (
  _appEnv: "production" | "development",
): Layer.Layer<Auth, DevLearnerRefused, LearnerDirectory> =>
  // TODO: appEnv === "production" -> Layer fails with DevLearnerRefused (boot stops).
  //       Otherwise: ensure the dev-learner user row, then
  //       authorize(_, c) = c is "learn" | "compile" ? Authorized.grant(devPrincipal, c, now)
  //                                                 : Forbidden{ need: c }
  //       whoami(_)       = Some({ username: "dev-learner", displayName: "Development learner" })
  Layer.effect(Auth, Effect.die("not implemented"))
