/**
 * Composition root. The ONLY module that imports @workspace/infra. Builds one ManagedRuntime
 * per process; server functions and server routes run every Effect through it.
 *
 * Boot fails (non-zero exit, health check never green) when: configuration is invalid
 * (including AUTH_MODE=dev-learner with APP_ENV=production), migrations fail, a catalog bundle
 * does not decode or index, a licence text is missing, or the compile sandbox answers with the
 * wrong jail or without a profile a registered technology needs.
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
  databaseAnswers,
  LearnerDirectorySql,
  LearningStoreSql,
  RateLimitsMemory,
  SecureRandomLive,
  Settings,
  SettingsLive,
  type SiteFiles,
  SiteFilesFromDisk,
  sqlLayer,
  TechnologiesStatic,
} from "@workspace/infra"
import { Effect, Layer, Logger, ManagedRuntime } from "effect"
import { technologies } from "../technologies.ts"

export { SiteFiles } from "@workspace/infra"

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
      ).pipe(Layer.provideMerge(sqlLayer(`${settings.dataDir}/app.sqlite`)), Layer.provide(SecureRandomLive)),
    ),
  ),
)

/** Phase 6 adds the accounts Layer here, picked by AUTH_MODE. Nothing else in the graph changes. */
const AuthByMode = Layer.unwrap(Settings.use((settings) => Effect.succeed(DevLearnerAuthLive(settings.env))))

const ExecutionBySettings = Layer.unwrap(Settings.use(({ compiler }) => Effect.succeed(ExecutionLive(compiler))))

const SiteFilesBySettings = Layer.unwrap(Settings.use((settings) => Effect.succeed(SiteFilesFromDisk(settings))))

const AppLive = Layer.mergeAll(LearningLive, ExecutionBySettings, AuthByMode, SiteFilesBySettings).pipe(
  Layer.provideMerge(Ports),
  Layer.provideMerge(SettingsLive),
  // Merged, not only provided: what runs on the runtime later logs with it too.
  Layer.provideMerge(Logger.layer([Logger.consoleJson])),
)

/** What server functions and routes may use. The runtime holds the ports too, for `health` alone. */
export type AppServices = Learning | Execution | Auth | SiteFiles

const full = ManagedRuntime.make(AppLive)

export const runtime: ManagedRuntime.ManagedRuntime<AppServices, unknown> = full

/** Builds everything, or fails with the reason. */
export const boot = () => full.runPromise(Settings.use(Effect.succeed))
export const health = () => full.runPromise(databaseAnswers)
