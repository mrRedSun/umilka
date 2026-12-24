/** What both jails' processes share: the jail's API on a Unix socket that only the service may open. */
import { chmod, rm } from "node:fs/promises"
import type { SandboxFault, SandboxHealth } from "@workspace/compiler-protocol"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { jailHostConfig, orRefuseToStart } from "./config.ts"
import { boundedServer } from "./http.ts"
import { jailApi } from "./jail-api.ts"
import { type JobHost, runJob } from "./run-job.ts"

/** `ready` runs before the socket opens, and again whenever somebody asks for the jail's health. */
export const serveJail = (kind: SandboxHealth["jail"], host: JobHost, ready: Effect.Effect<void, SandboxFault>) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { socketPath } = yield* jailHostConfig(kind)
      yield* orRefuseToStart(ready)
      // A killed container leaves its socket file behind, and listening on it again would fail.
      yield* Effect.promise(() => rm(socketPath, { force: true }))
      const openToTheService = Layer.effectDiscard(Effect.promise(() => chmod(socketPath, 0o660)))
      const api = jailApi(kind)
      const handlers = HttpApiBuilder.group(api, "jail", (group) =>
        Effect.succeed(group.handle("run", ({ payload }) => runJob(host, payload)).handle("ready", () => ready)),
      )
      return HttpRouter.serve(HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)), { disableLogger: true }).pipe(
        Layer.provideMerge(openToTheService),
        Layer.provide(boundedServer({ path: socketPath })),
      )
    }),
  )
