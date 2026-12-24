/**
 * The compile workers over HTTP: HTTPS with a pinned CA and a bearer token in production, or a Unix socket
 * when the worker is on this machine, and the same protocol to a local container in development. This says
 * what became of one request. What follows from that for the worker is decided in compile-pool.ts, and for
 * the job in the app's queue.
 */
import { readFileSync } from "node:fs"
import { Agent as HttpAgent } from "node:http"
import { Agent as HttpsAgent } from "node:https"
import type { Socket } from "node:net"
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import { CompilerUnavailable, CompileWorkers, WorkerLost } from "@workspace/app"
import { CompilerApi, SandboxAuth, type SandboxHealth } from "@workspace/compiler-protocol"
import type { CompileProfileId } from "@workspace/domain"
import { Effect, Layer, Option, type Redacted } from "effect"
import { HttpClient, HttpClientError, HttpClientRequest } from "effect/http"
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api"
import { CompilerRefused, type CompileWorker, makeCompilePool } from "./compile-pool.ts"

export interface CompileWorkersOptions {
  /** One address for each worker. `unix:/<path>` is a socket of this machine. */
  readonly urls: ReadonlyArray<URL>
  /** One token and one CA for all of them (docs/adr/0009) but those behind a socket (docs/adr/0010). */
  readonly token: Redacted.Redacted<string>
  readonly caFile: Option.Option<string>
  readonly timeoutMs: number
  readonly production: boolean
  /** Every profile a registered technology needs. */
  readonly profiles: ReadonlyArray<CompileProfileId>
}

const sandboxProblem = (
  health: SandboxHealth,
  { production, profiles }: Pick<CompileWorkersOptions, "production" | "profiles">,
): string | null => {
  if (production && health.jail !== "nsjail") return `the compile sandbox uses the ${health.jail} jail`
  const missing = profiles.find((profile) => !health.profiles.includes(profile))
  return missing === undefined ? null : `the compile sandbox does not have the profile ${missing}`
}

/** Node's name for what happened to a connection, such as ECONNREFUSED. The message would have the address in it. */
const codeOf = (cause: unknown): string | null =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" ? cause.code : null

/**
 * How a request ended without the worker's answer: there was no connection, it broke, also in the middle
 * of an answer, or the status is one that a server gives while it stops (this one's is an empty 503) or
 * a proxy with nobody behind it. Null for everything that the worker did say.
 */
const lossOf = (error: unknown): string | null => {
  if (!HttpClientError.isHttpClientError(error)) return null
  const { reason } = error
  if (reason._tag === "TransportError") return codeOf(reason.cause) ?? reason._tag
  const status = error.response?.status ?? 0
  return codeOf(reason.cause) ?? ([502, 503, 504].includes(status) ? `status ${status}` : null)
}

/** For the log. It names no address and quotes nothing that was sent. */
const wordsOf = (error: { readonly _tag: string; readonly detail?: string }): string =>
  lossOf(error) ?? (error.detail === undefined ? error._tag : `${error._tag}: ${error.detail}`)

/** The other machine's kernel answers, however busy its worker is. It is asked at 0, 1 and 3 s. */
const connectMs = 5_000
/** After so long without a word the kernel asks the other one, every second, and gives up after ten times. */
const quietMs = 2_000

/**
 * A machine that loses its power or its network says nothing. Without this the app would wait for it as
 * long as for a slow compile, and then not know which of the two it was. The kernels settle it between
 * them: a small worker has one core, and needs it for the job.
 */
const watched = (socket: Socket): Socket => {
  const tooLate = setTimeout(
    () => socket.destroy(Object.assign(new Error("no connection in time"), { code: "ETIMEDOUT" })),
    connectMs,
  )
  return socket
    .once("close", () => clearTimeout(tooLate))
    .once("connect", () => {
      clearTimeout(tooLate)
      socket.setKeepAlive(true, quietMs)
    })
}

class WatchedHttp extends HttpAgent {
  override createConnection(...args: Parameters<HttpAgent["createConnection"]>) {
    return watched(super.createConnection(...args) as Socket)
  }
}
class WatchedHttps extends HttpsAgent {
  override createConnection(...args: Parameters<HttpsAgent["createConnection"]>) {
    return watched(super.createConnection(...args) as Socket)
  }
}

const isHere = ({ protocol }: URL): boolean => protocol === "unix:"

/**
 * The way to one worker, and what it wants to see. Each request makes a connection of its own, so none is sent
 * into one that died unnoticed.
 */
const wayTo = (url: URL, { token, caFile }: CompileWorkersOptions) => {
  const socket: NodeHttpClient.HttpAgentOptions = isHere(url) ? { socketPath: url.pathname } : {}
  const agents = Layer.sync(NodeHttpClient.HttpAgent, () => ({
    http: new WatchedHttp(socket),
    https: new WatchedHttps(
      Option.match(caFile, { onNone: () => ({}), onSome: (path) => ({ ca: readFileSync(path) }) }),
    ),
  }))
  const credentials = HttpApiMiddleware.layerClient(SandboxAuth, ({ next, request }) =>
    next(isHere(url) ? request : HttpClientRequest.bearerToken(request, token)),
  )
  return Layer.merge(credentials, NodeHttpClient.layerNodeHttpNoAgent.pipe(Layer.provide(agents)))
}

const makeWorker = (url: URL, options: CompileWorkersOptions) =>
  HttpApiClient.make(CompilerApi, {
    // A socket has no host. The name is only what the request says.
    transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl(isHere(url) ? "http://worker" : url.origin)),
  }).pipe(
    Effect.provide(wayTo(url, options)),
    Effect.map(
      ({ jobs }): CompileWorker => ({
        ask: jobs.health().pipe(
          Effect.mapError((error) => new CompilerUnavailable({ detail: wordsOf(error) })),
          Effect.filterOrFail(
            (health) => sandboxProblem(health, options) === null,
            (health) => new CompilerRefused({ message: sandboxProblem(health, options) ?? "" }),
          ),
        ),
        compile: ({ profile, output, entry, files }) =>
          profile === null
            ? Effect.fail(new CompilerUnavailable({ detail: "the unit names no compile profile" }))
            : Effect.mapError(jobs.compile({ payload: { profile, output, entry, files } }), (error) => {
                if (error._tag === "SandboxBusy") return error
                const detail = wordsOf(error)
                return lossOf(error) === null ? new CompilerUnavailable({ detail }) : new WorkerLost({ detail })
              }),
      }),
    ),
  )

/** So that whoever reads the log knows what is not there. OPERATIONS.md says for whom that is fine. */
const sayIfHere = (urls: ReadonlyArray<URL>) =>
  urls.some(isHere)
    ? Effect.logWarning(
        "The compiler shares this machine with the app. No VM is around it, so this is for learners you know.",
      )
    : Effect.void

/** Every worker of the settings, watched for as long as the app runs. */
export const CompileWorkersRemote = (options: CompileWorkersOptions): Layer.Layer<CompileWorkers, CompilerRefused> =>
  Layer.effect(
    CompileWorkers,
    sayIfHere(options.urls).pipe(
      Effect.andThen(Effect.forEach(options.urls, (url) => makeWorker(url, options))),
      Effect.flatMap((workers) => makeCompilePool(workers, options)),
    ),
  )
