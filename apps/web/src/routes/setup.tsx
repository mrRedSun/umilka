/** /setup#<token>: the first account of a new server, which is an admin. The link is in the server's log. */
import { createFileRoute } from "@tanstack/react-router"
import { WithLink } from "../account/link.tsx"
import { NewAccount } from "../account/new-account.tsx"
import { needAccounts } from "../account/visitor.ts"
import { pageTitle } from "../lib/page-title.ts"

export const Route = createFileRoute("/setup")({
  loader: needAccounts,
  head: () => ({ meta: [{ title: pageTitle("Set up") }] }),
  component: () => (
    <WithLink purpose="setup" newLink="Starting the server again writes a new one to its log, until there is an admin.">
      {(link) => (
        <>
          <h1 className="font-semibold text-3xl">Set up this site</h1>
          <p className="mt-3 max-w-prose">
            Make the first account. It is an admin's, and everybody else needs an invite.
          </p>
          <NewAccount link={link} purpose="setup" />
        </>
      )}
    </WithLink>
  ),
})
