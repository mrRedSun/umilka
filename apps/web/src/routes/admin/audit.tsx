/** /admin/audit?before=<id>: what happened to accounts, newest first. Kept for a year. */
import { createFileRoute, Link } from "@tanstack/react-router"
import { needAdmin } from "../../admin/access.ts"
import { actionWords, detailWords } from "../../admin/audit-words.ts"
import { AdminPage, Cell, Row, Table } from "../../admin/layout.tsx"
import { loadAudit } from "../../admin/load.ts"
import { pageTitle } from "../../lib/page-title.ts"
import { utcMinute } from "../../lib/time.ts"

export const Route = createFileRoute("/admin/audit")({
  validateSearch: ({ before }: Record<string, unknown>): { before?: number } =>
    typeof before === "number" && Number.isSafeInteger(before) ? { before } : {},
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) => loadAudit(deps.before, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Audit log") }] }),
  component: Audit,
})

function Audit() {
  const { items, next } = Route.useLoaderData()
  const { before } = Route.useSearch()
  return (
    <AdminPage title="Audit log">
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
      <p className="mt-6 flex gap-6">
        {before !== undefined && (
          <Link to="/admin/audit" search={{}} className="link">
            Newest
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/audit" search={{ before: next }} className="link">
            Older
          </Link>
        )}
      </p>
    </AdminPage>
  )
}
