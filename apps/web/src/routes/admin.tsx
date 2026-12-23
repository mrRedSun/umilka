/**
 * /admin: invites, reset links and disabled accounts. Somebody who is no admin finds no such page.
 * An admin who signed in without single sign-on, where it is required, is told how to get in.
 */
import { createFileRoute, Link, notFound } from "@tanstack/react-router"
import { Everybody, Invite } from "../account/admin.tsx"
import { needAccounts, toSignIn } from "../account/visitor.ts"
import { Message, Page } from "../components/shell.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { getAccounts } from "../server/admin-functions.ts"
import { call } from "../server/call.ts"
import { GetAccounts } from "../server/contracts.ts"

export const Route = createFileRoute("/admin")({
  loader: async ({ location }) => {
    await needAccounts()
    const result = await call(getAccounts, GetAccounts, {})
    if (result.ok) return { entries: result.value }
    if (result.error._tag === "Unauthenticated") throw toSignIn(location)
    if (result.error._tag === "Forbidden" && result.error.need === "admin-sso") return { entries: null }
    if (result.error._tag === "Forbidden" || result.error._tag === "NotFound") throw notFound()
    throw new Error("the accounts could not be loaded")
  },
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Accounts") }] }),
  component: Admin,
})

function Admin() {
  const { entries } = Route.useLoaderData()
  if (entries === null) {
    return (
      <Message title="Sign in with single sign-on" action={null}>
        <p className="max-w-prose">
          Admin work needs a session that began with single sign-on, and this one began with a password. Sign out, then
          sign in with single sign-on.{" "}
          <Link to="/settings" className="link">
            Settings
          </Link>
        </p>
      </Message>
    )
  }
  return (
    <Page>
      <h1 className="font-semibold text-3xl">Accounts</h1>
      <Invite />
      <Everybody entries={entries} />
    </Page>
  )
}
