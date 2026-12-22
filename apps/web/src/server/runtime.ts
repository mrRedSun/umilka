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
  DevLearnerAuthLive,
  type Execution,
  ExecutionLive,
  type Learning,
  LearningLive,
} from "@workspace/app"
import {
  ArtifactStoreFs,
  CatalogFromBundles,
  CompileLogSql,
  CompilerRemote,
  LearnerDirectorySql,
  LearningStoreSql,
  RateLimitsMemory,
  SecureRandomLive,
  Settings,
  SettingsLive,
  sqlLayer,
  TechnologiesStatic,
} from "@workspace/infra"
import { Effect, Layer, ManagedRuntime } from "effect"
import { technologies } from "../technologies.ts"

/** Every port, built from the validated settings. */
const Ports = Layer.unwrap(
  Settings.use((settings) =>
    Effect.succeed(
      Layer.mergeAll(
        LearnerDirectorySql,
        LearningStoreSql,
        CompileLogSql,
        ArtifactStoreFs({ directory: `${settings.dataDir}/artifacts`, maxBytes: settings.artifactCacheBytes }),
        CompilerRemote({
          ...settings.compiler,
          production: settings.env === "production",
          profiles: technologies.map(({ compile }) => compile.profile),
        }),
        RateLimitsMemory,
        CatalogFromBundles(settings.catalogDir, technologies),
        TechnologiesStatic(technologies),
      ).pipe(Layer.provide(sqlLayer(`${settings.dataDir}/app.sqlite`)), Layer.provide(SecureRandomLive)),
    ),
  ),
)

/** Phase 6 adds the accounts Layer here, picked by AUTH_MODE. Nothing else in the graph changes. */
const AuthByMode = Layer.unwrap(Settings.use((settings) => Effect.succeed(DevLearnerAuthLive(settings.env))))

const ExecutionBySettings = Layer.unwrap(Settings.use(({ compiler }) => Effect.succeed(ExecutionLive(compiler))))

export const AppLive = Layer.mergeAll(LearningLive, ExecutionBySettings, AuthByMode).pipe(
  Layer.provide(Ports),
  Layer.provide(SettingsLive),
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
