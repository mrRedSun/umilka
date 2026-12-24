/** What the service and the jails share: a bounded HTTP server, JSON logs and a clean stop. */
import { chmod, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { createServer as createTlsServer } from "node:https"
import type { ListenOptions } from "node:net"
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import { ByteSize, Cause, Effect, Exit, Layer, Logger, Redacted } from "effect"
import { HttpIncomingMessage } from "effect/http"

/**
 * The source cap is 256 KiB of UTF-8 (domain sourceHardLimits). JSON can double it with escapes
 * such as \n and \", so 1 MiB fits every honest job and bounds the rest.
 */
export const maxBodyBytes = 1024 * 1024

/** A certificate and its key, both in PEM. */
export interface Tls {
  readonly cert: string
  readonly key: Redacted.Redacted<string>
}

const limits = { headersTimeout: 5_000, requestTimeout: 10_000, maxHeaderSize: 8 * 1024 }

/**
 * Speaks https when it is given a certificate. Its clients are the app and the health check, so nothing
 * older than TLS 1.3 has to work. Stopping interrupts jobs at once instead of waiting for them: a
 * compile is cheap to repeat.
 */
export const boundedServer = (listen: ListenOptions, tls?: Tls) =>
  Layer.mergeAll(
    NodeHttpServer.layer(
      () =>
        tls === undefined
          ? createServer(limits)
          : createTlsServer({
              ...limits,
              // Node waits two minutes. Until the handshake is done the limits above do not count.
              ...{ handshakeTimeout: 5_000, minVersion: "TLSv1.3" },
              ...{ cert: tls.cert, key: Redacted.value(tls.key) },
            }),
      { ...listen, disablePreemptiveShutdown: true },
    ),
    Layer.succeed(HttpIncomingMessage.MaxBodySize, ByteSize.fromInputUnsafe(maxBodyBytes)),
  )

/** The same on a Unix socket, which its user and its group may open. */
export const socketServer = (path: string) =>
  Layer.unwrap(
    // A killed container leaves its socket file behind, and listening on it again would fail.
    Effect.as(
      Effect.promise(() => rm(path, { force: true })),
      Layer.effectDiscard(Effect.promise(() => chmod(path, 0o660))).pipe(Layer.provideMerge(boundedServer({ path }))),
    ),
  )

export const runService = <E>(service: Layer.Layer<never, E>): void =>
  Layer.launch(service).pipe(Effect.provide(Logger.layer([Logger.consoleJson])), (main) =>
    NodeRuntime.runMain(main, {
      // SIGTERM interrupts the service. That is the normal way to stop, not a failure.
      teardown: (exit, onExit) => onExit(Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) ? 1 : 0),
    }),
  )
