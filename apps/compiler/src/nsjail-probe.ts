/**
 * Runs jail-probe where the compiler would run, and prints how it ended, as JSON. For the escape suite
 * and for checking a real VM by hand; the service never starts it:
 *
 *   docker compose exec --user 65534:65534 jail /nodejs/bin/node /app/nsjail-probe.mjs look
 */
import { Effect } from "effect"
import { nsjailHost } from "./nsjail.ts"
import { runInCell } from "./run-job.ts"

const probe = runInCell(nsjailHost("/job"), {}, () => ["/opt/jail/bin/jail-probe", ...process.argv.slice(2)])

const { end, refused, limit } = await Effect.runPromise(Effect.scoped(probe))
process.stdout.write(JSON.stringify({ code: end.code, signal: end.signal, said: end.stderr, refused, limit }))
