/** GET /api/diagrams/<name>.svg: a lesson's diagram, sanitized when the content was built. */
import { createFileRoute } from "@tanstack/react-router"
import { diagramResponse } from "../../server/downloads.server.ts"

export const Route = createFileRoute("/api/diagrams/$asset")({
  server: { handlers: { GET: ({ params, request }) => diagramResponse(params.asset, request.signal) } },
})
