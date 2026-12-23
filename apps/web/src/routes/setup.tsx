/** /setup#<token>: the first account of a new server, which is an admin. The link is in the server's log. */
import { createFileRoute } from "@tanstack/react-router"
import { WithLink, type WorkingLink } from "../account/link.tsx"
import { NewAccount } from "../account/new-account.tsx"
import { SsoJoin, ssoSearch, ssoWords } from "../account/sso.tsx"
import { needAccounts } from "../account/visitor.ts"
import { Notice } from "../components/notice.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { useVisitor } from "../lib/visitor.ts"

export const Route = createFileRoute("/setup")({
  validateSearch: ({ sso }: Record<string, unknown>) => ssoSearch(sso),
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
          <WithSso link={link} purpose="setup" />
        </>
      )}
    </WithLink>
  ),
})

const WithSso = ({ link, purpose }: { readonly link: WorkingLink; readonly purpose: "invite" | "setup" }) => {
  const { sso } = useVisitor()
  const { sso: came } = Route.useSearch()
  if (sso === null) return null
  return (
    <>
      {came !== undefined && (
        <Notice tone="problem" className="mt-8 max-w-md">
          {ssoWords(came, sso.label)}
        </Notice>
      )}
      <SsoJoin link={link} purpose={purpose} label={sso.label} />
    </>
  )
}
