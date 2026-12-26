/** What a learner can do with their own account, as sections of the settings page. */
import { useRouter } from "@tanstack/react-router"
import type { LinkedIdentity } from "@workspace/app"
import { Redacted } from "effect"
import { useState } from "react"
import { Field, Form, KnownUsername, type Problems } from "../components/form.tsx"
import { useQuestion } from "../components/question.tsx"
import { type Said, SaidNotice } from "../components/said.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import { Button } from "../components/ui/button.tsx"
import { plural } from "../lib/plural.ts"
import { utcDay } from "../lib/time.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { beginLink, changePassword, signOutOthers, unlink } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginLink, ChangePassword, SignOutOthers, Unlink } from "../server/contracts.ts"
import { LeaveButton } from "./leave-button.tsx"
import { NewPasswordField, passwordProblem } from "./new-password.tsx"
import { signOutHere } from "./sign-out.ts"
import { generalWords } from "./words.ts"

export const Sessions = ({ others }: { readonly others: number }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const leave = async () => {
    setSaid(null)
    setSaid({ tone: "problem", words: await signOutHere() })
  }
  const endOthers = async () => {
    setSaid(null)
    const result = await call(signOutOthers, SignOutOthers, {})
    if (!result.ok) return setSaid({ tone: "problem", words: generalWords(result.error) })
    await router.invalidate()
    setSaid({ tone: "plain", words: "Every other browser is signed out." })
  }
  usePageActions(others > 0 ? [{ title: "Sign out everywhere else", run: () => void endOthers() }] : [])
  return (
    <>
      <SaidNotice said={said} />
      <p>{others === 0 ? "In this browser only." : `In this browser and ${plural(others, "other")}.`}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <ActionButton act={leave}>Sign out</ActionButton>
        {others > 0 && <ActionButton act={endOthers}>Sign out everywhere else</ActionButton>}
      </div>
    </>
  )
}

export const Password = ({ username }: { readonly username: string }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  /** A new form for every change, so no password stays in a field. */
  const [round, setRound] = useState(0)
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    setSaid(null)
    const [current, next] = [value("current"), value("password")]
    const wrong = { current: "That is not your current password." }
    if (current.length > 256) return wrong
    const input = { current: Redacted.make(current), next: Redacted.make(next) }
    const result = await call(changePassword, ChangePassword, input)
    if (!result.ok) return result.error._tag === "SignInFailed" ? wrong : { form: generalWords(result.error) }
    setSaid({ tone: "plain", words: "Your password is changed. Every other browser is signed out." })
    setRound(round + 1)
    await router.invalidate()
    return null
  }
  return (
    <>
      <SaidNotice said={said} />
      <Form
        key={round}
        send={send}
        checks={{ password: passwordProblem }}
        submit="Change password"
        submitVariant="outline"
        className="mt-0 max-w-4xl"
      >
        <KnownUsername username={username} />
        <div className="grid gap-x-8 *:max-w-md 2xl:grid-cols-2">
          <Field name="current" label="Current password" type="password" autoComplete="current-password" />
          <NewPasswordField label="New password" />
        </div>
      </Form>
    </>
  )
}

export const SignOnLinks = ({
  label,
  identities,
}: {
  /** Null when no identity provider is configured now. */
  readonly label: string | null
  readonly identities: ReadonlyArray<LinkedIdentity>
}) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const { ask, dialog } = useQuestion()
  const take = async ({ provider, subject }: LinkedIdentity) => {
    setSaid(null)
    const result = await call(unlink, Unlink, { provider, subject })
    if (result.ok) {
      await router.invalidate()
      return setSaid({ tone: "plain", words: "Unlinked. Other browsers that signed in with it are signed out." })
    }
    const { error } = result
    const words =
      error._tag !== "StillNeeded"
        ? generalWords(error)
        : error.by === "account"
          ? "You could not sign in any more. Ask an admin for a link that sets a password first."
          : "You are the last admin who can sign in here. Make another one first."
    setSaid({ tone: "problem", words })
  }
  const askToTake = (identity: LinkedIdentity) =>
    ask(
      {
        title: identity.current ? `Unlink ${label}?` : "Unlink this account?",
        confirm: "Unlink",
        danger: true,
        children: identity.current
          ? `You cannot sign in with ${label} any more. Other browsers that signed in with it are signed out.`
          : "It signs nobody in now. You would have to link it again if its provider came back.",
      },
      () => take(identity),
    )
  return (
    <>
      <SaidNotice said={said} />
      <div className="space-y-6">
        {identities.map((identity) => (
          <div key={`${identity.provider} ${identity.subject}`}>
            <p>
              {identity.current ? `Linked to ${label}` : "Linked to a provider that is no longer in use"} since{" "}
              {utcDay(identity.createdAt)}: <span className="break-all">{identity.subject}</span>
            </p>
            <Button variant="danger" className="mt-4" onClick={() => askToTake(identity)}>
              Unlink
            </Button>
          </div>
        ))}
        {label !== null && !identities.some(({ current }) => current) && (
          <div>
            <p className="mb-4">Not linked.</p>
            <LeaveButton begin={() => call(beginLink, BeginLink, {})}>{`Link ${label}`}</LeaveButton>
          </div>
        )}
      </div>
      {dialog}
    </>
  )
}
