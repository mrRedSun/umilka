/** /admin/audit?user=<username>&action=<action>&before=<id>: what happened to accounts, newest first. Kept for a year. */
import { createFileRoute, Link } from "@tanstack/react-router"
import { needAdmin } from "../../admin/access.ts"
import { actionIn, actionWords, allActions, detailWords } from "../../admin/audit-words.ts"
import { ChoiceFilter, Filters, TextFilter } from "../../admin/filters.tsx"
import { AdminPage, Cell, Row, Table } from "../../admin/layout.tsx"
import { type AuditSearch, loadAudit } from "../../admin/load.ts"
import { filterIn, foundWords } from "../../admin/search.ts"
import { pageTitle } from "../../lib/page-title.ts"
import { utcMinute } from "../../lib/time.ts"

export const Route = createFileRoute("/admin/audit")({
  validateSearch: ({ user, action, before }: Record<string, unknown>): AuditSearch => ({
    user: filterIn(user),
    action: actionIn(action),
    before: typeof before === "number" && Number.isSafeInteger(before) ? before : undefined,
  }),
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) => loadAudit(deps, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Audit log") }] }),
  component: Audit,
})

function Audit() {
  const { items, total, next } = Route.useLoaderData()
  const { user, action, before } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <AdminPage title="Audit log">
      <Filters
        label="Filter the audit log"
        values={{ user: user ?? "", action: action ?? "" }}
        found={foundWords(total, "entry", "entries", [user, action && actionWords(action)])}
        apply={(value) => {
          const search = { user: filterIn(value("user")), action: actionIn(value("action")) }
          void navigate({ search, replace: true, resetScroll: false })
        }}
      >
        <TextFilter name="user" label="Username, all of it" />
        <ChoiceFilter name="action" label="What happened" all="Everything" choices={allActions} />
      </Filters>
      {items.length > 0 && (
        <Table label="Audit log" columns={["When (UTC)", "What", "Who", "About", "Network", "Details"]}>
          {items.map((entry) => (
            <Row key={entry.id}>
              <Cell>{utcMinute(entry.at)}</Cell>
              <Cell>{actionWords(entry.action)}</Cell>
              <Cell>{entry.actor ?? ""}</Cell>
              <Cell>{entry.subject ?? ""}</Cell>
              <Cell>{entry.network}</Cell>
              <Cell>{detailWords(entry)}</Cell>
            </Row>
          ))}
        </Table>
      )}
      <p className="mt-6 flex gap-6">
        {before !== undefined && (
          <Link to="/admin/audit" search={{ user, action }} className="link">
            Newest
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/audit" search={{ user, action, before: next }} className="link">
            Older
          </Link>
        )}
      </p>
    </AdminPage>
  )
}
