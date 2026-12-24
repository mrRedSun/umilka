/** What an admin can do, without a word about how it looks: one thing at a time, and what came of it. */
import { useRouter } from "@tanstack/react-router"
import type { InviteSummary, NotLinked, StillNeeded, UserSummary } from "@workspace/app"
import type { Role } from "@workspace/domain"
import type { Redacted } from "effect"
import { useState } from "react"
import { generalWords } from "../account/words.ts"
import { createInvite, createReset, removeTotp, revokeInvite, setDisabled, setRole } from "../server/admin-functions.ts"
import { call, type Envelope } from "../server/call.ts"
import { CreateInvite, CreateReset, RemoveTotp, RevokeInvite, SetDisabled, SetRole } from "../server/contracts.ts"

/** A link that is shown once. */
export interface FreshLink {
  readonly what: string
  readonly url: Redacted.Redacted<string>
}

/** What came of the last thing done, until the next one or until it is closed. */
export type Outcome =
  | { readonly _tag: "Done"; readonly words: string }
  | { readonly _tag: "Problem"; readonly words: string }
  | ({ readonly _tag: "Link" } & FreshLink)

type Refusal = Parameters<typeof generalWords>[0] | StillNeeded | NotLinked

const words = (error: Refusal): string => {
  if (error._tag === "StillNeeded") return "This is the last admin who can get in. Make another one first."
  if (error._tag === "NotLinked") {
    return "Nothing changed: an admin needs single sign-on here. They have to link it in their settings first."
  }
  if (error._tag === "NotFound") return "That is gone meanwhile. Here is how it is now."
  return generalWords(error)
}

const useActions = () => {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  /** Runs one call, says what came of it and shows the page as it is afterwards. */
  const run = async <A>(ask: () => Promise<Envelope<A, Refusal>>, done: (value: A) => string | FreshLink) => {
    if (busy) return
    setBusy(true)
    setOutcome(null)
    try {
      const result = await ask()
      if (result.ok) {
        const came = done(result.value)
        setOutcome(typeof came === "string" ? { _tag: "Done", words: came } : { _tag: "Link", ...came })
      } else setOutcome({ _tag: "Problem", words: words(result.error) })
      // Without an answer there is nothing newer to show, and asking again would lose the page and the words.
      if (result.ok || result.error._tag !== "CallFailed") await router.invalidate()
    } finally {
      setBusy(false)
    }
  }
  return { busy, outcome, close: () => setOutcome(null), run }
}

export const useUserActions = () => {
  const { run, ...state } = useActions()
  return {
    ...state,
    resetLink: ({ id, username }: UserSummary) =>
      run(
        () => call(createReset, CreateReset, { userId: id }),
        ({ url }) => ({
          what: `Sets a new password for ${username}. It works once, for an hour.`,
          url,
        }),
      ),
    turnOffTotp: ({ id, username }: UserSummary) =>
      run(
        () => call(removeTotp, RemoveTotp, { userId: id }),
        () => `${username} signs in without a code now.`,
      ),
    disable: ({ id, username }: UserSummary) =>
      run(
        () => call(setDisabled, SetDisabled, { userId: id, disabled: true }),
        () => `${username} is signed out everywhere and cannot sign in.`,
      ),
    enable: ({ id, username }: UserSummary) =>
      run(
        () => call(setDisabled, SetDisabled, { userId: id, disabled: false }),
        () => `${username} can sign in again.`,
      ),
    giveRole: ({ id, username }: UserSummary, role: Role) =>
      run(
        () => call(setRole, SetRole, { userId: id, role }),
        () => `${username} is ${role === "admin" ? "an admin" : "a learner"} now.`,
      ),
  }
}

export const useInviteActions = () => {
  const { run, ...state } = useActions()
  return {
    ...state,
    invite: (role: Role) =>
      run(
        () => call(createInvite, CreateInvite, { role }),
        ({ url }) => ({
          what: `Makes one account for ${role === "admin" ? "an admin" : "a learner"}. It works once, for 7 days.`,
          url,
        }),
      ),
    revoke: ({ id }: InviteSummary) =>
      run(
        () => call(revokeInvite, RevokeInvite, { id }),
        () => "The invite is revoked. Its link does not work any more.",
      ),
  }
}
