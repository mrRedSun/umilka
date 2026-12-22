/** The dev jail as the service sees it: the other end of the socket. See jail.ts for what it is not. */
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import { SandboxFault } from "@workspace/compiler-protocol"
import { ByteSize, Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpIncomingMessage } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Jail, jailLimits } from "./jail.ts"
import { JailApi } from "./jail-api.ts"

/**
 * Room for the largest program in base64 and the diagnostics in JSON. Without it the service's own
 * cap on request bodies (http.ts) would apply to the jail's answers too.
 */
const maxAnswerBytes = 2 * (jailLimits.fileBytes + jailLimits.diagnosticBytes)

export const DevJail = (socketPath: string): Layer.Layer<Jail> =>
  Layer.effect(
    Jail,
    Effect.gen(function* () {
      const client = yield* HttpApiClient.make(JailApi, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl("http://jail")),
      })
      const noAnswer = () => new SandboxFault({ detail: "the jail did not answer" })
      return Jail.of({
        kind: "dev",
        run: (job) =>
          client.jail.run({ payload: job }).pipe(
            Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.fromInputUnsafe(maxAnswerBytes)),
            Effect.mapError((error) => (error._tag === "SandboxFault" ? error : noAnswer())),
          ),
        ready: client.jail.ready().pipe(Effect.mapError(noAnswer)),
      })
    }),
  ).pipe(Layer.provide(NodeHttpClient.layerNodeHttpOptions({ socketPath })))
