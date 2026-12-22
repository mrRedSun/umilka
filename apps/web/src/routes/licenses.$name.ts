/** GET /licenses/<name>.txt: the unmodified licence texts. Public. Any other name is a 404. */
import { createFileRoute } from "@tanstack/react-router"
import { licenceResponse } from "../server/downloads.server.ts"

export const Route = createFileRoute("/licenses/$name")({
  server: { handlers: { GET: ({ params, request }) => licenceResponse(params.name, request.signal) } },
})
