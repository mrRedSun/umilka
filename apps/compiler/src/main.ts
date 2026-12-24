/**
 * Compile sandbox service. Runs in a VM of its own, on the app's machine (deploy/app/one-machine.yaml) or in
 * development, always next to the container that holds the jail.
 * Never executes the compiled program. One job = one fresh jail = one rustc process.
 *
 *   POST /v1/compile -> token -> body cap -> CompileJob schema -> profile rules -> slot, or a
 *   bounded wait -> Jail.run (jail.ts) -> interpret -> reply
 */
import { CompilerApi } from "@workspace/compiler-protocol"
import { Effect, Layer, Schedule } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { orRefuseToStart, serviceConfig } from "./config.ts"
import { boundedServer, runService, socketServer } from "./http.ts"
import { Jail } from "./jail.ts"
import { AuthLive, JobsLive } from "./service.ts"
import { SocketJail } from "./socket-jail.ts"

/**
 * With nsjail the service does not start until the jail has proved itself (self-test.ts). A jail that
 * is only slow gets ten seconds. There is no other jail to fall back to.
 */
const proven = Layer.effectDiscard(
  Jail.use((jail) => jail.ready).pipe(
    Effect.retry({ schedule: Schedule.spaced("500 millis"), times: 20 }),
    orRefuseToStart,
  ),
)

const service = Layer.unwrap(
  Effect.map(serviceConfig, (config) => {
    // The request logger is off: it would log URLs and headers. JobsLive logs each job.
    const server = HttpRouter.serve(
      HttpApiBuilder.layer(CompilerApi).pipe(
        Layer.provide(JobsLive({ slots: config.slots, queue: config.queue })),
        Layer.provide(AuthLive(config.token)),
      ),
      // The line about listening would say http in either case.
      { disableLogger: true, disableListenLog: true },
    ).pipe(
      Layer.tap(() => Effect.logInfo("listening", { ...config.listen, https: config.tls !== undefined })),
      Layer.provide(
        "path" in config.listen ? socketServer(config.listen.path) : boundedServer(config.listen, config.tls),
      ),
    )
    return (config.jail === "nsjail" ? Layer.provide(server, proven) : server).pipe(
      Layer.provide(SocketJail(config.jail, config.socketPath)),
    )
  }),
)

runService(service)
