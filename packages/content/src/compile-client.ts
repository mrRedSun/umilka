/** The compile sandbox as `content verify` uses it: the same protocol the app speaks. */
import { CompilerApi, SandboxAuth, type SandboxHealth } from "@workspace/compiler-protocol"
import { type BuildUnit, ContentRunFailed } from "@workspace/domain"
import { Effect, Layer, type Redacted, Schedule } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api"
import type { CompileUnit } from "./verify.ts"

export interface CompileClient {
  readonly compile: CompileUnit
  readonly health: Effect.Effect<SandboxHealth, ContentRunFailed>
}

const failed = (error: { readonly _tag: string; readonly detail?: string }) =>
  new ContentRunFailed({
    detail: `the compile sandbox: ${error._tag}${error.detail === undefined ? "" : `: ${error.detail}`}`,
  })

export const makeCompileClient = (options: {
  readonly url: string
  readonly token: Redacted.Redacted<string>
}): Effect.Effect<CompileClient> =>
  Effect.gen(function* () {
    const client = yield* HttpApiClient.make(CompilerApi, {
      transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl(options.url)),
    })
    const compile = (unit: BuildUnit) =>
      unit.profile === null
        ? Effect.fail(new ContentRunFailed({ detail: "this technology has no compile profile" }))
        : client.jobs
            .compile({ payload: { profile: unit.profile, output: unit.output, entry: unit.entry, files: unit.files } })
            .pipe(
              // A course has more programs than the sandbox has room in its queue.
              Effect.retry({
                while: (error) => error._tag === "SandboxBusy",
                schedule: Schedule.spaced(200),
                times: 300,
              }),
              Effect.mapError(failed),
            )
    return { compile, health: Effect.mapError(client.jobs.health(), failed) }
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        FetchHttpClient.layer,
        HttpApiMiddleware.layerClient(SandboxAuth, ({ next, request }) =>
          next(HttpClientRequest.bearerToken(request, options.token)),
        ),
      ),
    ),
  )
