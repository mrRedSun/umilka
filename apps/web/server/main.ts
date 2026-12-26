/**
 * `node server/main.ts`: starts the built app. SIGTERM and SIGINT stop it: no new requests, a few
 * seconds for the current ones, then compiles are interrupted and the database is closed.
 */
import { createHttpServer } from "./http.ts"

const graceMs = 5_000
/** Under Docker's default of 10 s, after which it kills. */
const limitMs = 9_000

const say = (message: string, more: object = {}) =>
  process.stdout.write(`${JSON.stringify({ message, timestamp: new Date().toISOString(), ...more })}\n`)

// React and Start read it when they load, and their development modes are slower and say more.
process.env.NODE_ENV = "production"

const { href } = new URL("../dist/server/server.js", import.meta.url)
// biome-ignore lint/nursery/noUnsafeTypeAssertion: the build of that very module, which the compiler does not see
const build = (await import(href)) as typeof import("../src/server.ts")

const app = await build.startApp().catch((cause: unknown) => {
  process.stderr.write(`cannot start: ${cause instanceof Error ? cause.message : String(cause)}\n`)
  process.exit(1)
})

const http = createHttpServer(app)
http.server.on("error", (cause) => {
  process.stderr.write(`cannot listen on ${app.host}:${app.port}: ${cause.message}\n`)
  process.exit(1)
})
http.server.listen(app.port, app.host, () => say("listening", { host: app.host, port: app.port }))

const stop = async (signal: string) => {
  say("stopping", { signal })
  setTimeout(() => process.exit(1), limitMs).unref()
  await http.stop(graceMs)
  await app.close()
  say("stopped")
  process.exit(0)
}
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void stop(signal))
