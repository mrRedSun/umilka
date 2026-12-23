/** /reset#<token>: a new password. Everybody who was signed in to the account is signed out. */
import { createFileRoute, Link } from "@tanstack/react-router"
import { Redacted } from "effect"
import { useState } from "react"
import { enter } from "../account/enter.ts"
import { WithLink, type WorkingLink } from "../account/link.tsx"
import { NewPasswordField, passwordProblem } from "../account/new-password.tsx"
import { needAccounts } from "../account/visitor.ts"
import { generalWords } from "../account/words.ts"
import { Form, KnownUsername, type Problems } from "../components/form.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { resetPassword } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { ResetPassword } from "../server/contracts.ts"

export const Route = createFileRoute("/reset")({
  loader: needAccounts,
  head: () => ({ meta: [{ title: pageTitle("Choose a new password") }] }),
  component: () => (
    <WithLink purpose="reset" newLink="Ask whoever sent it for a new one.">
      {(link) => <Reset link={link} />}
    </WithLink>
  ),
})

const Reset = ({ link }: { readonly link: WorkingLink }) => {
  const [done, setDone] = useState(false)
  if (done) {
    return (
      <>
        <h1 className="font-semibold text-3xl">Your password is changed</h1>
        <p role="status" className="mt-3 max-w-prose">
          Sign in with it and a code from your authenticator app.
        </p>
        <Link to="/sign-in" className={buttonVariants({ variant: "primary", className: "mt-8" })}>
          Sign in
        </Link>
      </>
    )
  }
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    const password = value("password")
    const problem = passwordProblem(password)
    if (problem !== null) return { password: problem }
    const result = await call(resetPassword, ResetPassword, { token: link.token, password: Redacted.make(password) })
    if (result.ok && result.value === "signed-in") return enter("/")
    if (result.ok) setDone(true)
    else if (result.error._tag === "LinkInvalid") link.onInvalid()
    else return { form: generalWords(result.error) }
    return null
  }
  return (
    <>
      <h1 className="font-semibold text-3xl">Choose a new password</h1>
      <p className="mt-3 max-w-prose">
        For the account <strong className="font-semibold">{link.username}</strong>. It is signed out everywhere else.
      </p>
      <Form send={send} submit="Change password">
        {link.username !== null && <KnownUsername username={link.username} />}
        <NewPasswordField label="New password" />
      </Form>
    </>
  )
}
