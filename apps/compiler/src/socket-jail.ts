/** A jail as the service sees it: the other end of the socket. jail.ts says what is behind it. */
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import { JailLost, lossOf, SandboxFault, type SandboxHealth } from "@workspace/compiler-protocol"
import { ByteSize, Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpIncomingMessage } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Jail, jailLimits } from "./jail.ts"
import { jailApi } from "./jail-api.ts"

/**
 * Room for the largest program in base64 and the diagnostics in JSON. Without it the service's own
 * cap on request bodies (http.ts) would apply to the jail's answers too.
 */
const maxAnswerBytes = 2 * (jailLimits.fileBytes + jailLimits.diagnosticBytes)

export const SocketJail = (kind: SandboxHealth["jail"], socketPath: string): Layer.Layer<Jail> =>
  Layer.effect(
    Jail,
    Effect.gen(function* () {
      const client = yield* HttpApiClient.make(jailApi(kind), {
        transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl("http://jail")),
      })
      const noAnswer = { detail: `the ${kind} jail did not answer` }
      const faultOf = (error: { readonly _tag: string }) =>
        error instanceof SandboxFault ? error : new SandboxFault(noAnswer)
      return Jail.of({
        kind,
        run: (job) =>
          client.jail.run({ payload: job }).pipe(
            Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.fromInputUnsafe(maxAnswerBytes)),
            Effect.mapError((error) => (lossOf(error) === null ? faultOf(error) : new JailLost(noAnswer))),
          ),
        ready: client.jail.ready().pipe(Effect.mapError(faultOf)),
      })
    }),
  ).pipe(Layer.provide(NodeHttpClient.layerNodeHttpOptions({ socketPath })))
