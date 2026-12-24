/** /admin/invites: make one, see which can still be used, and take one back. */
import { createFileRoute } from "@tanstack/react-router"
import { needAdmin } from "../../admin/access.ts"
import { AdminPage, Cell, Row, Table } from "../../admin/layout.tsx"
import { loadInvites } from "../../admin/load.ts"
import { useInviteActions } from "../../admin/use-actions.ts"
import { Button } from "../../components/ui/button.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { utcMinute } from "../../lib/time.ts"

export const Route = createFileRoute("/admin/invites")({
  beforeLoad: needAdmin,
  loader: loadInvites,
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Invites") }] }),
  component: Invites,
})

function Invites() {
  const invites = Route.useLoaderData()
  const { busy, said, link, invite, revoke } = useInviteActions()
  return (
    <AdminPage title="Invites" said={said} link={link}>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="primary" inactive={busy} onClick={() => void invite("user")}>
          Invite a learner
        </Button>
        <Button inactive={busy} onClick={() => void invite("admin")}>
          Invite an admin
        </Button>
      </div>
      {invites.length === 0 ? (
        <p className="mt-6">No invite is open.</p>
      ) : (
        <Table label="Open invites" columns={["For", "Made by", "Made (UTC)", "Works until (UTC)", "Actions"]}>
          {invites.map((open) => (
            <Row key={open.id}>
              <Cell>{open.role === "admin" ? "An admin" : "A learner"}</Cell>
              <Cell>{open.createdBy ?? "The server's owner"}</Cell>
              <Cell>{utcMinute(open.createdAt)}</Cell>
              <Cell>{utcMinute(open.expiresAt)}</Cell>
              <Cell>
                <Button size="small" inactive={busy} onClick={() => void revoke(open)}>
                  Revoke<span className="sr-only"> the invite of {utcMinute(open.createdAt)}</span>
                </Button>
              </Cell>
            </Row>
          ))}
        </Table>
      )}
    </AdminPage>
  )
}
