/** GET /api/artifacts/<id>: a compiled program, for the learner whose request compiled it. */
import { createFileRoute } from "@tanstack/react-router"
import { artifactResponse } from "../../server/downloads.server.ts"

export const Route = createFileRoute("/api/artifacts/$artifactId")({
  server: { handlers: { GET: ({ params, request }) => artifactResponse(params.artifactId, request.signal) } },
})
