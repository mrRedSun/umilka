/** /admin/users?after=<username>: everybody who has an account, and what can be done about it. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { UserSummary } from "@workspace/app"
import { useState } from "react"
import { needAdmin } from "../../admin/access.ts"
import { AdminPage, Cell, Row, Table } from "../../admin/layout.tsx"
import { loadUsers } from "../../admin/load.ts"
import { useUserActions } from "../../admin/use-actions.ts"
import { Button } from "../../components/ui/button.tsx"
import { ConfirmDialog } from "../../components/ui/confirm-dialog.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { utcDay } from "../../lib/time.ts"
import { useVisitor } from "../../lib/visitor.ts"

export const Route = createFileRoute("/admin/users")({
  validateSearch: ({ after }: Record<string, unknown>): { after?: string } =>
    typeof after === "string" && after.length <= 64 ? { after } : {},
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) => loadUsers(deps.after, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Users") }] }),
  component: Users,
})

const signsInWith = ({ password, totp, linked }: UserSummary, passwords: boolean): string => {
  const ways = [
    ...(password && passwords ? [totp ? "password and code" : "password"] : []),
    ...(linked ? ["single sign-on"] : []),
  ]
  return ways.length === 0 ? "nothing" : ways.join(", ")
}

function Users() {
  const { items, next } = Route.useLoaderData()
  const { after } = Route.useSearch()
  const { learner, passwords } = useVisitor()
  const { busy, said, link, resetLink, turnOffTotp, disable, enable } = useUserActions()
  const [leaving, setLeaving] = useState<UserSummary | null>(null)
  return (
    <AdminPage title="Users" said={said} link={link}>
      <Table label="Users" columns={["Username", "Name", "Role", "Signs in with", "Since", "State", "Actions"]}>
        {items.map((user) => (
          <Row key={user.id}>
            <Cell>{user.username}</Cell>
            <Cell>{user.displayName}</Cell>
            <Cell>{user.role === "admin" ? "Admin" : "Learner"}</Cell>
            <Cell>{signsInWith(user, passwords)}</Cell>
            <Cell>{utcDay(user.createdAt)}</Cell>
            <Cell>{user.disabled ? "Disabled" : "Active"}</Cell>
            <Cell>
              <div className="flex gap-2">
                {passwords && !user.disabled && (
                  <Button size="small" inactive={busy} onClick={() => void resetLink(user)}>
                    Reset link<span className="sr-only"> for {user.username}</span>
                  </Button>
                )}
                {user.totp && (
                  <Button size="small" inactive={busy} onClick={() => void turnOffTotp(user)}>
                    Turn off codes<span className="sr-only"> for {user.username}</span>
                  </Button>
                )}
                {user.disabled ? (
                  <Button size="small" inactive={busy} onClick={() => void enable(user)}>
                    Enable<span className="sr-only"> {user.username}</span>
                  </Button>
                ) : (
                  user.username !== learner?.username && (
                    <Button size="small" inactive={busy} onClick={() => setLeaving(user)}>
                      Disable<span className="sr-only"> {user.username}</span>
                    </Button>
                  )
                )}
              </div>
            </Cell>
          </Row>
        ))}
      </Table>
      <p className="mt-6 flex gap-6">
        {after !== undefined && (
          <Link to="/admin/users" search={{}} className="link">
            First page
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/users" search={{ after: next }} className="link">
            Next page
          </Link>
        )}
      </p>
      <ConfirmDialog
        open={leaving !== null}
        title={`Disable ${leaving?.username ?? ""}?`}
        confirm="Disable"
        cancel="Cancel"
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          if (leaving !== null) void disable(leaving)
          setLeaving(null)
        }}
      >
        They are signed out everywhere and cannot sign in. Invites they made stop working. Their progress is kept.
      </ConfirmDialog>
    </AdminPage>
  )
}
