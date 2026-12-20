/**
 * GET /api/artifacts/<id>: compiled wasm for the signed-in learner who requested it.
 * Content-Type application/wasm; Cache-Control private, max-age=31536000, immutable
 * (content-addressed). 404 for unknown ids AND for artifacts no compile request of this user
 * produced (compile_jobs ownership), so the two cases look the same.
 */
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/api/artifacts/$artifactId")({
  server: {
    handlers: {
      GET: async () => {
        // TODO: decode ArtifactId, Auth.authorize(cookie, "compile"), Execution.artifact.
        throw new Error("not implemented")
      },
    },
  },
})
