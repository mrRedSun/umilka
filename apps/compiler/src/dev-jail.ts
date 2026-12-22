/** The dev jail as the service sees it: the other end of the socket. See jail.ts for what it is not. */
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import { SandboxFault } from "@workspace/compiler-protocol"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Jail } from "./jail.ts"
import { JailApi } from "./jail-api.ts"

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
          client.jail
            .run({ payload: job })
            .pipe(Effect.mapError((error) => (error._tag === "SandboxFault" ? error : noAnswer()))),
        ready: client.jail.ready().pipe(Effect.mapError(noAnswer)),
      })
    }),
  ).pipe(Layer.provide(NodeHttpClient.layerNodeHttpOptions({ socketPath })))
