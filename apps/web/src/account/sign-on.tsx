/** The way out to the identity provider: a form without fields, so it is busy, ends and explains like any other. */
import { Form } from "../components/form.tsx"
import { beginSignOn } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginSignOn } from "../server/contracts.ts"
import { leaveFor } from "./enter.ts"
import { generalWords } from "./words.ts"

/** `to` is where the visitor goes once signed in. */
export const SignOn = ({ label, to }: { readonly label: string; readonly to: string }) => (
  <Form
    submit={`Sign in with ${label}`}
    className="mt-0"
    send={async () => {
      const result = await call(beginSignOn, BeginSignOn, { to })
      return result.ok ? leaveFor(result.value.redirect) : { form: generalWords(result.error) }
    }}
  >
    {null}
  </Form>
)
