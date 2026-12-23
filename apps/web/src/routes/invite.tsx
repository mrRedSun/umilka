/** /invite#<token>: makes one account. */
import { createFileRoute } from "@tanstack/react-router"
import { WithLink, type WorkingLink } from "../account/link.tsx"
import { NewAccount } from "../account/new-account.tsx"
import { SsoJoin, ssoSearch, ssoWords } from "../account/sso.tsx"
import { needAccounts } from "../account/visitor.ts"
import { Notice } from "../components/notice.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { useVisitor } from "../lib/visitor.ts"

export const Route = createFileRoute("/invite")({
  validateSearch: ({ sso }: Record<string, unknown>) => ssoSearch(sso),
  loader: needAccounts,
  head: () => ({ meta: [{ title: pageTitle("Create your account") }] }),
  component: () => (
    <WithLink purpose="invite" newLink="Ask whoever sent it for a new one.">
      {(link) => (
        <>
          <h1 className="font-semibold text-3xl">Create your account</h1>
          <p className="mt-3 max-w-prose">You are invited. Your progress and your code are kept in your account.</p>
          <NewAccount link={link} purpose="invite" />
          <WithSso link={link} purpose="invite" />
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
