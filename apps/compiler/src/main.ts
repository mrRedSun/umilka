/**
 * Compile sandbox service. Runs in the dedicated Proxmox VM (prod) or a local container (dev).
 * Never executes the compiled program. One job = one fresh jail = one rustc process.
 *
 *   POST /v1/compile -> token -> body cap -> CompileJob schema -> profile rules -> slot, or a
 *   bounded wait -> Jail.run (jail.ts) -> interpret -> reply
 */
import { CompilerApi } from "@workspace/compiler-protocol"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { serviceConfig } from "./config.ts"
import { DevJail } from "./dev-jail.ts"
import { boundedServer, runService } from "./http.ts"
import { AuthLive, JobsLive } from "./service.ts"

const service = Layer.unwrap(
  Effect.map(serviceConfig, (config) =>
    // The request logger is off: it would log URLs and headers. JobsLive logs each job.
    HttpRouter.serve(
      HttpApiBuilder.layer(CompilerApi).pipe(
        Layer.provide(JobsLive({ slots: config.slots, queue: config.queue })),
        Layer.provide(AuthLive(config.token)),
      ),
      { disableLogger: true },
    ).pipe(Layer.provide(DevJail(config.socketPath)), Layer.provide(boundedServer({ port: config.port }))),
  ),
)

runService(service)
