/**
 * The form behind an invite and behind the setup link. The names are chosen here either way; what
 * proves who somebody is, is a password, or the identity provider they go to next.
 */
import { DisplayName, parseUsername } from "@workspace/domain"
import { Option, Redacted, Schema } from "effect"
import { useState } from "react"
import { Field, Form, type Problems } from "../components/form.tsx"
import { Button } from "../components/ui/button.tsx"
import { useVisitor } from "../lib/visitor.ts"
import { beginAccount, createAccount } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginAccount, CreateAccount } from "../server/contracts.ts"
import { enter, leaveFor } from "./enter.ts"
import type { WorkingLink } from "./link.tsx"
import { NewPasswordField, passwordProblem } from "./new-password.tsx"
import { generalWords } from "./words.ts"

const decodeName = Schema.decodeUnknownOption(DisplayName)

export const NewAccount = ({ link, purpose }: { readonly link: WorkingLink; readonly purpose: "invite" | "setup" }) => {
  const { signOn } = useVisitor()
  const [wantsSso, setWantsSso] = useState(false)
  const withSso = signOn !== null && (wantsSso || !link.password)
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    const displayName = decodeName(value("name").trim())
    const username = parseUsername(value("username"))
    const password = value("password")
    const badPassword = withSso ? null : passwordProblem(password)
    if (Option.isNone(displayName) || Option.isNone(username) || badPassword !== null) {
      return {
        ...(Option.isNone(displayName) ? { name: "Write the name you want to see here, up to 64 characters." } : {}),
        ...(Option.isNone(username)
          ? {
              username:
                "Use 2 to 32 characters: a to z, digits, dots, dashes and underscores, a letter or digit first.",
            }
          : {}),
        ...(badPassword === null ? {} : { password: badPassword }),
      }
    }
    const account = { token: link.token, purpose, displayName: displayName.value, username: username.value }
    const result = withSso
      ? await call(beginAccount, BeginAccount, account)
      : await call(createAccount, CreateAccount, { ...account, password: Redacted.make(password) })
    if (result.ok) return result.value === null ? enter("/") : leaveFor(result.value.redirect)
    if (result.error._tag === "UsernameTaken") return { username: "That name is taken. Choose another." }
    if (result.error._tag !== "LinkInvalid") return { form: generalWords(result.error) }
    link.onInvalid()
    return null
  }
  return (
    <Form
      send={send}
      submit={withSso ? `Continue with ${signOn}` : "Create account"}
      more={
        signOn !== null &&
        link.password && (
          <Button variant="quiet" onClick={() => setWantsSso(!wantsSso)}>
            {withSso ? "Use a password instead" : `Use ${signOn} instead`}
          </Button>
        )
      }
    >
      <Field
        name="name"
        label="Your name"
        autoComplete="name"
        autoCapitalize="words"
        hint="Only you and the admins of this site see it."
      />
      <Field
        name="username"
        label="Username"
        autoComplete="username"
        hint={withSso ? "It cannot be changed." : "You sign in with it. It cannot be changed."}
      />
      {!withSso && <NewPasswordField />}
    </Form>
  )
}
