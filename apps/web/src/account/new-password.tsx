/** Choosing a password: the same field and the same rule wherever it is done. */
import { passwordLength } from "@workspace/domain"
import { Field } from "../components/form.tsx"

export const NewPasswordField = ({ label = "Password" }: { readonly label?: string }) => (
  <Field
    name="password"
    label={label}
    type="password"
    autoComplete="new-password"
    hint={`At least ${passwordLength.min} characters. A few unrelated words are good.`}
  />
)

export const passwordProblem = (password: string): string | null => {
  if (password.length < passwordLength.min) return `Use at least ${passwordLength.min} characters.`
  return password.length > passwordLength.max ? `Use at most ${passwordLength.max} characters.` : null
}
