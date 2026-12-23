/** The form behind an invite and behind the setup link. */
import { DisplayName, parseUsername } from "@workspace/domain"
import { Option, Redacted, Schema } from "effect"
import { Field, Form, type Problems } from "../components/form.tsx"
import { createAccount } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { CreateAccount } from "../server/contracts.ts"
import { enter } from "./enter.ts"
import type { WorkingLink } from "./link.tsx"
import { NewPasswordField, passwordProblem } from "./new-password.tsx"
import { generalWords } from "./words.ts"

const decodeName = Schema.decodeUnknownOption(DisplayName)

export const NewAccount = ({ link, purpose }: { readonly link: WorkingLink; readonly purpose: "invite" | "setup" }) => {
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    const displayName = decodeName(value("name").trim())
    const username = parseUsername(value("username"))
    const password = value("password")
    const badPassword = passwordProblem(password)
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
    const result = await call(createAccount, CreateAccount, {
      ...{ token: link.token, purpose, displayName: displayName.value, username: username.value },
      password: Redacted.make(password),
    })
    if (result.ok) return enter("/")
    if (result.error._tag === "UsernameTaken") return { username: "That name is taken. Choose another." }
    if (result.error._tag !== "LinkInvalid") return { form: generalWords(result.error) }
    link.onInvalid()
    return null
  }
  return (
    <Form send={send} submit="Create account">
      <Field name="name" label="Your name" autoComplete="name" autoCapitalize="words" hint="Only you see it." />
      <Field
        name="username"
        label="Username"
        autoComplete="username"
        hint="You sign in with it. It cannot be changed."
      />
      <NewPasswordField />
    </Form>
  )
}
