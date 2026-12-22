/**
 * Infrastructure adapters for @workspace/app ports, plus the validated runtime configuration.
 * Only apps/web/src/server/runtime.ts imports this package.
 */

// Deep import on purpose: the package index re-exports NodeRedis, which needs the optional
// redis peer we do not install (pnpm-workspace.yaml packageExtensions).
import * as NodeCrypto from "@effect/platform-node/NodeCrypto"
import { SqliteClient } from "@effect/sql-sqlite-node"
import {
  AccountStore,
  ArtifactStore,
  AuditLog,
  CompileLog,
  Compiler,
  Courses,
  LearningStore,
  RateLimits,
  Technologies,
} from "@workspace/app"
import type { Technology } from "@workspace/domain"
import { Context, Effect, Layer } from "effect"
import { AppConfig, type AppConfigShape } from "./config.ts"

export { AppConfig, type AppConfigShape } from "./config.ts"

/** The decoded configuration as a service. Boot fails with the offending key names. */
export class Settings extends Context.Service<Settings, AppConfigShape>()("infra/Settings") {}
export const AppConfigLive: Layer.Layer<Settings> = Layer.effect(Settings, Effect.die("not implemented")) // AppConfig.asEffect() + cross-field rules
void AppConfig

/** SQLite under DATA_DIR. WAL, foreign_keys=ON, busy_timeout 5000; migrations run at boot. */
export const SqlLive = SqliteClient.layer({ filename: "/data/app.sqlite" })

export const AccountStoreSql: Layer.Layer<AccountStore> = Layer.effect(AccountStore, Effect.die("not implemented"))
export const LearningStoreSql: Layer.Layer<LearningStore> = Layer.effect(LearningStore, Effect.die("not implemented"))
export const AuditLogSql: Layer.Layer<AuditLog> = Layer.effect(AuditLog, Effect.die("not implemented"))
export const CompileLogSql: Layer.Layer<CompileLog> = Layer.effect(CompileLog, Effect.die("not implemented"))
/** DATA_DIR/artifacts/<aa>/<id>.wasm plus a key index; LRU by bytes, evicts on put, no sweeper. */
export const ArtifactStoreFs: Layer.Layer<ArtifactStore> = Layer.effect(ArtifactStore, Effect.die("not implemented"))
/** HttpApiClient for @workspace/compiler-protocol over HTTPS, pinned CA, bearer token. */
export const CompilerRemote: Layer.Layer<Compiler> = Layer.effect(Compiler, Effect.die("not implemented"))
/** Bounded LRU tables, single instance; keys over 64 bytes stored as their SHA-256. */
export const RateLimitsMemory: Layer.Layer<RateLimits> = Layer.effect(RateLimits, Effect.die("not implemented"))
/**
 * Reads CATALOG_DIR/*.json (written by `content build` in the image build), decodes each with
 * CourseBundle, checks every course's technology is registered, indexes with indexCourse.
 * Any failure fails boot: the server never serves a course it could not fully decode.
 */
export const CatalogFromBundles = (_technologies: ReadonlyArray<Technology>): Layer.Layer<Courses> =>
  Layer.effect(Courses, Effect.die("not implemented"))
export const TechnologiesStatic = (technologies: ReadonlyArray<Technology>): Layer.Layer<Technologies> =>
  Layer.succeed(
    Technologies,
    Technologies.of({
      get: (_id) => {
        void technologies
        throw new Error("not implemented")
      },
    }),
  )

/** Node crypto (randomness, hashing, KDFs) for the adapters. */
export const CryptoLive = NodeCrypto.layer
