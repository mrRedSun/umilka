/**
 * The dev jail's process: runs as the compile user in a container with no network, no secrets and
 * a read-only root, and compiles what the service hands it over the socket.
 */
import { chmod, rm } from "node:fs/promises"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { jailHostConfig } from "./config.ts"
import { boundedServer, runService } from "./http.ts"
import { JailApi } from "./jail-api.ts"
import { devJobHost, runJob } from "./run-job.ts"

const host = devJobHost("/job")

const JailLive = HttpApiBuilder.group(JailApi, "jail", (handlers) =>
  Effect.succeed(handlers.handle("run", ({ payload }) => runJob(host, payload)).handle("ready", () => Effect.void)),
)

const jail = Layer.unwrap(
  Effect.gen(function* () {
    const { socketPath } = yield* jailHostConfig
    // A killed container leaves its socket file behind, and listening on it again would fail.
    yield* Effect.promise(() => rm(socketPath, { force: true }))
    const openToTheService = Layer.effectDiscard(Effect.promise(() => chmod(socketPath, 0o660)))
    return HttpRouter.serve(HttpApiBuilder.layer(JailApi).pipe(Layer.provide(JailLive)), { disableLogger: true }).pipe(
      Layer.provideMerge(openToTheService),
      Layer.provide(boundedServer({ path: socketPath })),
    )
  }),
)

runService(jail)
