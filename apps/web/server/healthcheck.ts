/** Container health check, for an image with no shell and no curl. */
import process from "node:process"

const answer = await fetch(`http://127.0.0.1:${process.env.PORT ?? "3000"}/healthz`, {
  // Below the `timeout` in deploy/app/compose.yaml.
  signal: AbortSignal.timeout(4_000),
}).catch(() => null)
process.exit(answer?.ok ? 0 : 1)
