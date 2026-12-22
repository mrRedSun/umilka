/**
 * Composition root. The ONLY module that imports @workspace/infra. Builds one ManagedRuntime
 * per process; server functions and server routes run every Effect through it.
 *
 * Boot fails (non-zero exit, health check never green) when: configuration is invalid
 * (including AUTH_MODE=dev-learner with APP_ENV=production),
 * migrations fail, a catalog bundle does not decode or index, or the compiler's health check
 * reports no profile for a registered technology that needs one.
 */

import {
  type Auth,
  AuthLive,
  DevLearnerAuthLive,
  type Execution,
  ExecutionLive,
  type Learning,
  LearningLive,
} from "@workspace/app"
import {
  AccountStoreSql,
  AppConfigLive,
  ArtifactStoreFs,
  AuditLogSql,
  CatalogFromBundles,
  CompilerRemote,
  CryptoLive,
  LearningStoreSql,
  RateLimitsMemory,
  Settings,
  SqlLive,
  TechnologiesStatic,
} from "@workspace/infra"
import { Effect, Layer, ManagedRuntime } from "effect"
import { technologies } from "../technologies.ts"

const Ports = Layer.mergeAll(
  AccountStoreSql,
  LearningStoreSql,
  AuditLogSql,
  ArtifactStoreFs,
  CompilerRemote,
  RateLimitsMemory,
  CatalogFromBundles(technologies),
  TechnologiesStatic(technologies),
).pipe(Layer.provide(SqlLive), Layer.provide(CryptoLive), Layer.provide(AppConfigLive))

/**
 * The one switch between phases: AUTH_MODE picks the Auth Layer. Nothing else in the graph
 * depends on which one it is. Accounts (sign-in, invites, admin) joins the graph in phase 6.
 */
const AuthByMode = Layer.unwrap(
  Effect.gen(function* () {
    const settings = yield* Settings
    return settings.authMode === "dev-learner" ? DevLearnerAuthLive(settings.env) : AuthLive
  }),
)

export const AppLive = Layer.mergeAll(LearningLive, ExecutionLive, AuthByMode).pipe(
  Layer.provide(Ports),
  Layer.provide(AppConfigLive),
)

export type AppServices = Learning | Execution | Auth

declare global {
  // Survives Vite HMR in dev so SQLite handles and fibers are not leaked per reload.
  var __appRuntime: ManagedRuntime.ManagedRuntime<AppServices, unknown> | undefined
}

export const runtime: ManagedRuntime.ManagedRuntime<AppServices, unknown> =
  globalThis.__appRuntime ?? ManagedRuntime.make(AppLive)
globalThis.__appRuntime = runtime

// Graceful shutdown: the Node server stops accepting, then dispose runs finalizers (SQLite
// closes, in-flight compiles are interrupted). Bounded by the compose stop_grace_period.
process.once("SIGTERM", () => void runtime.dispose())
