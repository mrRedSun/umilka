/**
 * Infrastructure adapters for @workspace/app ports, plus the validated runtime configuration.
 * Only apps/web/src/server/runtime.ts imports this package.
 */
// Deep import on purpose: the package index re-exports NodeRedis, which needs the optional
// redis peer we do not install (pnpm-workspace.yaml packageExtensions).
import * as NodeCrypto from "@effect/platform-node/NodeCrypto"

export { ArtifactStoreFs } from "./artifact-store.ts"
export { CatalogFromBundles, CatalogInvalid, TechnologiesStatic } from "./catalog.ts"
export { CompileLogSql } from "./compile-log.ts"
export { CompilerRefused, CompilerRemote } from "./compiler-remote.ts"
export { type AppConfigShape, appConfig, ConfigRefused } from "./config.ts"
export { LearnerDirectorySql } from "./learner-directory.ts"
export { LearningStoreSql } from "./learning-store.ts"
export { RateLimitsMemory } from "./rate-limits.ts"
export { Settings, SettingsLive } from "./settings.ts"
export { type BundledPackage, SiteFiles, SiteFilesFromDisk, SiteFilesInvalid } from "./site-files.ts"
export { databaseAnswers, sqlLayer } from "./sql.ts"

/** Secure randomness for ids and tickets. */
export const SecureRandomLive = NodeCrypto.layerSecureRandom
