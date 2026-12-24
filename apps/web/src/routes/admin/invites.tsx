/** /admin/invites: make one, see which can still be used, and take one back. */
import { createFileRoute } from "@tanstack/react-router"
import type { InviteSummary } from "@workspace/app"
import { needAdmin } from "../../admin/access.ts"
import { AdminPage } from "../../admin/layout.tsx"
import { loadInvites } from "../../admin/load.ts"
import { Nothing } from "../../admin/nothing.tsx"
import { toRevoke } from "../../admin/questions.ts"
import { type Column, Table } from "../../admin/table.tsx"
import { useInviteActions } from "../../admin/use-actions.ts"
import { useQuestion } from "../../components/question.tsx"
import { ActionButton } from "../../components/ui/action-button.tsx"
import { Button } from "../../components/ui/button.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { utcMinute } from "../../lib/time.ts"
import { usePageActions } from "../../palette/page-actions.ts"

export const Route = createFileRoute("/admin/invites")({
  beforeLoad: needAdmin,
  loader: loadInvites,
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Invites") }] }),
  component: Invites,
})

const forWhom = ({ role }: InviteSummary) => (role === "admin" ? "an admin" : "a learner")

function Invites() {
  const invites = Route.useLoaderData()
  const { busy, outcome, close, invite, revoke } = useInviteActions()
  const { ask, dialog } = useQuestion()
  usePageActions([
    { title: "Invite a learner", run: () => void invite("user") },
    { title: "Invite an admin", run: () => void invite("admin") },
  ])
  const columns: ReadonlyArray<Column<InviteSummary>> = [
    { name: "For", as: "title", show: ({ role }) => (role === "admin" ? "An admin" : "A learner") },
    { name: "Made by", long: true, show: ({ createdBy }) => createdBy ?? "The server's owner" },
    { name: "Made (UTC)", show: ({ createdAt }) => utcMinute(createdAt) },
    { name: "Works until (UTC)", show: ({ expiresAt }) => utcMinute(expiresAt) },
    {
      name: "Actions",
      as: "actions",
      show: (open) => (
        <Button
          size="small"
          variant="danger"
          inactive={busy}
          onClick={() => ask(toRevoke(forWhom(open)), () => revoke(open))}
        >
          <span>
            Revoke<span className="sr-only"> the invite of {utcMinute(open.createdAt)}</span>
          </span>
        </Button>
      ),
    },
  ]
  return (
    <AdminPage title="Invites" outcome={outcome} onClose={close}>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-10 gap-y-4">
        <p className="max-w-prose text-muted-foreground">
          An invite is a link that makes one account. It works once, for 7 days. You send it yourself.
        </p>
        <div className="flex flex-wrap gap-3">
          <ActionButton variant="primary" inactive={busy} act={() => invite("user")}>
            Invite a learner
          </ActionButton>
          <ActionButton inactive={busy} act={() => invite("admin")}>
            Invite an admin
          </ActionButton>
        </div>
      </div>
      {invites.length === 0 ? (
        <Nothing title="No invite is open.">
          <p className="text-muted-foreground">One that you make is listed here until it is used or too old.</p>
        </Nothing>
      ) : (
        <Table label="Open invites" columns={columns} items={invites} keyOf={({ id }) => id} />
      )}
      {dialog}
    </AdminPage>
  )
}
