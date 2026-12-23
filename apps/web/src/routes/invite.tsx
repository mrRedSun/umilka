/** /invite#<token>: makes one account. */
import { createFileRoute } from "@tanstack/react-router"
import { WithLink } from "../account/link.tsx"
import { NewAccount } from "../account/new-account.tsx"
import { needAccounts } from "../account/visitor.ts"
import { pageTitle } from "../lib/page-title.ts"

export const Route = createFileRoute("/invite")({
  loader: needAccounts,
  head: () => ({ meta: [{ title: pageTitle("Create your account") }] }),
  component: () => (
    <WithLink purpose="invite" newLink="Ask whoever sent it for a new one.">
      {(link) => (
        <>
          <h1 className="font-semibold text-3xl">Create your account</h1>
          <p className="mt-3 max-w-prose">You are invited. Your progress and your code are kept in your account.</p>
          <NewAccount link={link} purpose="invite" />
        </>
      )}
    </WithLink>
  ),
})
