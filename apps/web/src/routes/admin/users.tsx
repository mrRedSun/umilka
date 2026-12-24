/** /admin/users?q=<part of a name>&after=<username>: everybody who has an account, and what can be done about it. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { UserSummary } from "@workspace/app"
import { useState } from "react"
import { needAdmin } from "../../admin/access.ts"
import { Filters, TextFilter } from "../../admin/filters.tsx"
import { AdminPage, Cell, Row, Table } from "../../admin/layout.tsx"
import { loadUsers, type UsersSearch } from "../../admin/load.ts"
import { filterIn, foundWords } from "../../admin/search.ts"
import { useUserActions } from "../../admin/use-actions.ts"
import { type Question, toDisable, toMakeAdmin, toMakeLearner } from "../../admin/user-questions.ts"
import { ConfirmDialog } from "../../components/ui/alert-dialog.tsx"
import { Button } from "../../components/ui/button.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { utcDay } from "../../lib/time.ts"
import { useVisitor } from "../../lib/visitor.ts"

export const Route = createFileRoute("/admin/users")({
  validateSearch: ({ q, after }: Record<string, unknown>): UsersSearch => ({ q: filterIn(q), after: filterIn(after) }),
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) => loadUsers(deps, { abortController }),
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
  const { items, total, next } = Route.useLoaderData()
  const { q, after } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { learner, passwords } = useVisitor()
  const { busy, said, link, resetLink, turnOffTotp, disable, enable, giveRole } = useUserActions()
  const [asked, setAsked] = useState<{ readonly question: Question; readonly act: () => void } | null>(null)
  const [asking, setAsking] = useState(false)
  const ask = (question: Question, act: () => Promise<void>) => {
    setAsked({ question, act: () => void act() })
    setAsking(true)
  }
  const askDisable = (user: UserSummary) => ask(toDisable(user.username), () => disable(user))
  const askRole = (user: UserSummary) =>
    user.role === "admin"
      ? ask(toMakeLearner(user.username), () => giveRole(user, "user"))
      : ask(toMakeAdmin(user.username), () => giveRole(user, "admin"))
  return (
    <AdminPage title="Users" said={said} link={link}>
      <Filters
        label="Find users"
        values={{ q: q ?? "" }}
        found={foundWords(total, "user", "users", [q])}
        apply={(value) => void navigate({ search: { q: filterIn(value("q")) }, replace: true, resetScroll: false })}
      >
        <TextFilter name="q" label="Part of a username or name" />
      </Filters>
      {items.length > 0 && (
        <Table label="Users" columns={["Username", "Name", "Role", "Signs in with", "Since", "State", "Actions"]}>
          {items.map((user) => (
            <Row key={user.id}>
              <Cell>
                <Link to="/admin/audit" search={{ user: user.username }} preload={false} className="link">
                  <span className="sr-only">What happened to </span>
                  {user.username}
                </Link>
              </Cell>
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
                  {user.username !== learner?.username && (
                    <Button size="small" inactive={busy} onClick={() => askRole(user)}>
                      {user.role === "admin" ? "Make a learner" : "Make an admin"}
                      <span className="sr-only"> of {user.username}</span>
                    </Button>
                  )}
                  {user.disabled ? (
                    <Button size="small" inactive={busy} onClick={() => void enable(user)}>
                      Enable<span className="sr-only"> {user.username}</span>
                    </Button>
                  ) : (
                    user.username !== learner?.username && (
                      <Button size="small" inactive={busy} onClick={() => askDisable(user)}>
                        Disable<span className="sr-only"> {user.username}</span>
                      </Button>
                    )
                  )}
                </div>
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      <p className="mt-6 flex gap-6">
        {after !== undefined && (
          <Link to="/admin/users" search={{ q }} className="link">
            First page
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/users" search={{ q, after: next }} className="link">
            Next page
          </Link>
        )}
      </p>
      {asked !== null && (
        <ConfirmDialog
          {...asked.question}
          open={asking}
          cancel="Cancel"
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            asked.act()
          }}
        />
      )}
    </AdminPage>
  )
}
