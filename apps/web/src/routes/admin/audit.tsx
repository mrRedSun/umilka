/** /admin/audit?user=<username>&action=<action>&before=<id>: what happened to accounts, newest first. Kept for a year. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { AuditSummary } from "@workspace/app"
import { needAdmin } from "../../admin/access.ts"
import { actionIn, actionWords, allActions, detailWords } from "../../admin/audit-words.ts"
import { ChoiceFilter, Filters, TextFilter } from "../../admin/filters.tsx"
import { AdminPage } from "../../admin/layout.tsx"
import { type AuditSearch, loadAudit } from "../../admin/load.ts"
import { Nothing } from "../../admin/nothing.tsx"
import { filterIn, foundWords } from "../../admin/search.ts"
import { type Column, Pager, Table } from "../../admin/table.tsx"
import { buttonVariants } from "../../components/ui/button.tsx"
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
      {items.length > 0 ? (
        <Table label="Audit log" columns={columns} items={items} keyOf={({ id }) => id} />
      ) : (
        <Nothing title="Nothing like that has happened">
          <Link to="/admin/audit" search={{}} className={buttonVariants()}>
            Show everything
          </Link>
        </Nothing>
      )}
      <Pager>
        {before !== undefined && (
          <Link to="/admin/audit" search={{ user, action }} className={buttonVariants()}>
            Newest
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/audit" search={{ user, action, before: next }} className={buttonVariants()}>
            Older
          </Link>
        )}
      </Pager>
    </AdminPage>
  )
}

const columns: ReadonlyArray<Column<AuditSummary>> = [
  { name: "When (UTC)", show: ({ at }) => utcMinute(at) },
  { name: "What", as: "title", long: true, show: ({ action }) => actionWords(action) },
  { name: "Who", long: true, show: ({ actor }) => actor },
  { name: "About", long: true, show: ({ subject }) => subject },
  { name: "Network", show: ({ network }) => network },
  { name: "Details", long: true, show: detailWords },
]
