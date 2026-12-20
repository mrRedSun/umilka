/**
 * Composition root. The ONLY module that imports @workspace/infra. Builds one ManagedRuntime
 * per process; server functions and server routes run every Effect through it.
 *
 * Boot fails (non-zero exit, health check never green) when: configuration is invalid,
 * migrations fail, a catalog bundle does not decode or index, or the compiler's health check
 * reports no profile for a registered technology that needs one.
 */
import { Layer, ManagedRuntime } from "effect"
import { AuthLive, ExecutionLive, LearningLive, type Auth, type Execution, type Learning } from "@workspace/app"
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
  SqlLive,
  TechnologiesStatic,
} from "@workspace/infra"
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

export const AppLive = Layer.mergeAll(LearningLive, ExecutionLive, AuthLive).pipe(Layer.provide(Ports))

export type AppServices = Learning | Execution | Auth

declare global {
  // Survives Vite HMR in dev so SQLite handles and fibers are not leaked per reload.
  var __appRuntime: ManagedRuntime.ManagedRuntime<AppServices, unknown> | undefined
}

export const runtime: ManagedRuntime.ManagedRuntime<AppServices, unknown> =
  globalThis.__appRuntime ??= ManagedRuntime.make(AppLive)

// Graceful shutdown: the Node server stops accepting, then dispose runs finalizers (SQLite
// closes, in-flight compiles are interrupted). Bounded by the compose stop_grace_period.
process.once("SIGTERM", () => void runtime.dispose())
