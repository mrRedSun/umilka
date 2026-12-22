/**
 * App <-> compile sandbox contract. The ONE place HttpApi is used: a machine-to-machine API
 * with a typed client (infra/CompilerRemote) and server (apps/compiler). Both sides decode.
 */

import { CompileProfileId, Diagnostic, FilePath, SourceFiles } from "@workspace/domain"
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSecurity } from "effect/http-api"

export const CompileJob = Schema.Struct({
  profile: CompileProfileId,
  output: Schema.Literals(["program", "tests"]),
  entry: FilePath,
  files: SourceFiles,
})

export const CompileReply = Schema.TaggedUnion({
  Compiled: { wasm: Schema.Uint8ArrayFromBase64, warnings: Schema.Array(Diagnostic) },
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  /** Which limit stopped the job. The app caches only "output" (app ports.ts). */
  LimitExceeded: { limit: Schema.Literals(["output", "pids", "cpu", "memory", "wall"]) },
})

/** All jail slots busy and the sandbox's own queue full. The app maps this to "busy". */
export class SandboxBusy extends Schema.TaggedError<SandboxBusy>()("SandboxBusy", {}) {}

/** Bearer token shared by app and sandbox (COMPILER_TOKEN), over TLS with a pinned CA. */
export class SandboxAuth extends HttpApiMiddleware.Service<SandboxAuth>()("SandboxAuth", {
  security: { bearer: HttpApiSecurity.bearer },
}) {}

export const CompilerApi = HttpApi.make("compiler")
  .add(
    HttpApiGroup.make("jobs")
      .add(
        HttpApiEndpoint.post("compile", "/v1/compile", {
          payload: CompileJob,
          success: CompileReply,
          error: SandboxBusy,
        }),
      )
      .add(
        HttpApiEndpoint.get("health", "/v1/health", {
          success: Schema.Struct({
            profiles: Schema.Array(CompileProfileId),
            /** "nsjail" in production. The app refuses to start in production against "dev". */
            jail: Schema.Literals(["nsjail", "dev"]),
          }),
        }),
      ),
  )
  .middleware(SandboxAuth)
