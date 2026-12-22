/**
 * GET /licenses/<name>.txt: the unmodified licence texts from LICENSES/, copied into the image.
 * Public, text/plain, long cache. Only names in the allowlist (Apache-2.0, CC-BY-4.0); anything
 * else is 404.
 */
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/licenses/$name")({
  server: {
    handlers: {
      GET: async () => {
        // TODO: name in ["Apache-2.0.txt", "CC-BY-4.0.txt"] -> stream /app/LICENSES/<name>
        throw new Error("not implemented")
      },
    },
  },
})
