/**
 * The compile sandbox over HTTP: HTTPS with a pinned CA and a bearer token in production, the
 * same protocol to a local container in development.
 */
import { readFileSync } from "node:fs"
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import { Compiler, CompilerBusy, CompilerUnavailable } from "@workspace/app"
import { CompilerApi, SandboxAuth, type SandboxHealth } from "@workspace/compiler-protocol"
import type { CompileProfileId } from "@workspace/domain"
import { Data, Effect, Layer, Option, type Redacted } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api"

export interface CompilerRemoteOptions {
  readonly url: URL
  readonly token: Redacted.Redacted<string>
  readonly caFile: Option.Option<string>
  readonly production: boolean
  /** Every profile a registered technology needs. */
  readonly profiles: ReadonlyArray<CompileProfileId>
}

/** The sandbox answered, and this app must not use it. */
export class CompilerRefused extends Data.TaggedError("CompilerRefused")<{ readonly message: string }> {}

export const sandboxProblem = (
  health: SandboxHealth,
  { production, profiles }: Pick<CompilerRemoteOptions, "production" | "profiles">,
): string | null => {
  if (production && health.jail !== "nsjail") return `the compile sandbox uses the ${health.jail} jail`
  const missing = profiles.find((profile) => !health.profiles.includes(profile))
  return missing === undefined ? null : `the compile sandbox does not have the profile ${missing}`
}

const unavailable = (error: { readonly _tag: string; readonly detail?: string }) =>
  new CompilerUnavailable({ detail: error.detail === undefined ? error._tag : `${error._tag}: ${error.detail}` })

/**
 * A sandbox that answers wrongly stops the boot. One that does not answer does not: reading
 * lessons works without it, and it is asked again before the first compile.
 */
export const CompilerRemote = (options: CompilerRemoteOptions): Layer.Layer<Compiler, CompilerRefused> =>
  Layer.effect(
    Compiler,
    Effect.gen(function* () {
      const client = yield* HttpApiClient.make(CompilerApi, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl(options.url.origin)),
      })

      let trusted = false
      const inspect = client.jobs.health().pipe(
        Effect.timeout("5 seconds"),
        Effect.mapError(unavailable),
        Effect.flatMap((health) => {
          const problem = sandboxProblem(health, options)
          return problem === null
            ? Effect.sync(() => {
                trusted = true
              })
            : Effect.fail(new CompilerRefused({ message: problem }))
        }),
      )
      yield* inspect.pipe(
        Effect.catchTag("CompilerUnavailable", ({ detail }) =>
          Effect.logWarning("the compile sandbox does not answer; it is asked again at the first compile", { detail }),
        ),
      )
      const ensureTrusted = Effect.suspend(() => (trusted ? Effect.void : inspect)).pipe(
        Effect.catchTag("CompilerRefused", ({ message }) => Effect.fail(new CompilerUnavailable({ detail: message }))),
      )

      return Compiler.of({
        compile: ({ profile, output, entry, files }) =>
          Effect.gen(function* () {
            if (profile === null) return yield* new CompilerUnavailable({ detail: "the unit names no compile profile" })
            yield* ensureTrusted
            return yield* client.jobs
              .compile({ payload: { profile, output, entry, files } })
              .pipe(
                Effect.mapError((error) => (error._tag === "SandboxBusy" ? new CompilerBusy() : unavailable(error))),
              )
          }),
      })
    }),
  ).pipe(
    Layer.provide(
      HttpApiMiddleware.layerClient(SandboxAuth, ({ next, request }) =>
        next(HttpClientRequest.bearerToken(request, options.token)),
      ),
    ),
    Layer.provide(
      NodeHttpClient.layerNodeHttpOptions(
        Option.match(options.caFile, { onNone: () => ({}), onSome: (path) => ({ ca: readFileSync(path) }) }),
      ),
    ),
  )
