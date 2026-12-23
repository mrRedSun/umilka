/** GET /api/oidc/callback: where the identity provider sends a browser back to (server/sign-on-path.ts). */
import { createFileRoute } from "@tanstack/react-router"
import { signOnResponse } from "../../server/sign-on.server.ts"

export const Route = createFileRoute("/api/oidc/callback")({
  server: { handlers: { GET: ({ request }) => signOnResponse(request) } },
})
