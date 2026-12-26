/**
 * App <-> compile sandbox contract. The ONE place HttpApi is used across machines: a
 * machine-to-machine API with a typed client (infra/compile-worker.ts, `content verify`) and server
 * (apps/compiler). Both sides decode.
 */

import { CompileProfileId, Diagnostic, FilePath, SourceFiles } from "@workspace/domain"
import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSecurity } from "effect/http-api"

export { lossOf } from "./loss.ts"

export const CompileJob = Schema.Struct({
  profile: CompileProfileId,
  output: Schema.Literals(["program", "tests"]),
  entry: FilePath,
  files: SourceFiles,
})
export type CompileJob = typeof CompileJob.Type

/** Which limit stopped a job. The app caches only "output" (app ports.ts). */
export const CompileLimit = Schema.Literals(["output", "pids", "cpu", "memory", "wall"])
export type CompileLimit = typeof CompileLimit.Type

export const CompileReply = Schema.TaggedUnion({
  Compiled: { wasm: Schema.Uint8ArrayFromBase64, warnings: Schema.Array(Diagnostic) },
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  LimitExceeded: { limit: CompileLimit },
})
export type CompileReply = typeof CompileReply.Type

/**
 * All slots busy and the sandbox's own queue full. The job was not taken. An app that counts the slots
 * sees this only for the moment in which the worker still ends a job that somebody stopped.
 */
export class SandboxBusy extends Schema.TaggedError<SandboxBusy>()("SandboxBusy", {}, { httpApiStatus: 503 }) {}

/** The job decodes but this sandbox cannot build it: an unknown profile, or a missing entry file. */
export class InvalidJob extends Schema.TaggedError<InvalidJob>()(
  "InvalidJob",
  { detail: Schema.String },
  { httpApiStatus: 422 },
) {}

/**
 * The sandbox failed, not the source: the compiler crashed, the disk failed. Never cached. `detail` is
 * for logs and holds no source text.
 */
export class SandboxFault extends Schema.TaggedError<SandboxFault>()(
  "SandboxFault",
  { detail: Schema.String },
  { httpApiStatus: 500 },
) {}

/**
 * The jail went away before it had answered, and the service in front of it is still there: they are two
 * containers, and one can stop or die before the other. Nothing is known about the job, so another worker
 * can do it. The status is that of a gateway with nobody behind it, which an app that does not know this
 * error yet takes for a lost worker too.
 */
export class JailLost extends Schema.TaggedError<JailLost>()(
  "JailLost",
  { detail: Schema.String },
  { httpApiStatus: 502 },
) {}

export class SandboxDenied extends Schema.TaggedError<SandboxDenied>()("SandboxDenied", {}, { httpApiStatus: 401 }) {}

/** Bearer token shared by app and sandbox (COMPILER_TOKEN), over TLS with a pinned CA. */
export class SandboxAuth extends HttpApiMiddleware.Service<SandboxAuth>()("SandboxAuth", {
  requiredForClient: true,
  security: { bearer: HttpApiSecurity.bearer },
  error: SandboxDenied,
}) {}

export const SandboxHealth = Schema.Struct({
  profiles: Schema.Array(CompileProfileId),
  /** "nsjail" in production. The app gives a worker that says "dev" no job in production. */
  jail: Schema.Literals(["nsjail", "dev"]),
  /**
   * How many jobs it takes at once. A release that does not say it yet gets one at a time, which is
   * right for every worker.
   */
  slots: Schema.Int.pipe(
    Schema.check(Schema.isBetween({ minimum: 1, maximum: 64 })),
    Schema.withDecodingDefaultKey(Effect.succeed(1)),
  ),
})
export type SandboxHealth = typeof SandboxHealth.Type

export const CompilerApi = HttpApi.make("compiler")
  .add(
    HttpApiGroup.make("jobs")
      .add(
        HttpApiEndpoint.post("compile", "/v1/compile", {
          payload: CompileJob,
          success: CompileReply,
          error: [SandboxBusy, InvalidJob, SandboxFault, JailLost],
        }),
      )
      /** Fails with SandboxFault while the jail does not answer, so a healthy reply means "can compile". */
      .add(HttpApiEndpoint.get("health", "/v1/health", { success: SandboxHealth, error: SandboxFault })),
  )
  .middleware(SandboxAuth)
