/** GET /auth/sso: the identity provider's way back. The redirect URI to register with the provider. */
import { createFileRoute } from "@tanstack/react-router"
import { ssoCallback } from "../server/sso.server.ts"

export const Route = createFileRoute("/auth/sso")({
  server: { handlers: { GET: ({ request }) => ssoCallback(request) } },
})
