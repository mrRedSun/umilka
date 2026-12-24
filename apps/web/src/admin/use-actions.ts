/** What an admin can do, without a word about how it looks: one thing at a time, and what came of it. */
import { useRouter } from "@tanstack/react-router"
import type { InviteSummary, NotLinked, StillNeeded, UserSummary } from "@workspace/app"
import type { Role } from "@workspace/domain"
import type { Redacted } from "effect"
import { useState } from "react"
import { generalWords } from "../account/words.ts"
import type { Said } from "../components/section.tsx"
import { createInvite, createReset, removeTotp, revokeInvite, setDisabled, setRole } from "../server/admin-functions.ts"
import { call, type Envelope } from "../server/call.ts"
import { CreateInvite, CreateReset, RemoveTotp, RevokeInvite, SetDisabled, SetRole } from "../server/contracts.ts"

/** A link that is shown once. */
export interface FreshLink {
  readonly what: string
  readonly url: Redacted.Redacted<string>
}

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
  const [said, setSaid] = useState<Said>(null)
  const [link, setLink] = useState<FreshLink | null>(null)

  /** Runs one call, says what came of it and shows the page as it is afterwards. */
  const run = async <A>(ask: () => Promise<Envelope<A, Refusal>>, done: (value: A) => string | FreshLink) => {
    if (busy) return
    setBusy(true)
    setSaid(null)
    setLink(null)
    try {
      const result = await ask()
      if (result.ok) {
        const outcome = done(result.value)
        if (typeof outcome === "string") setSaid({ tone: "plain", words: outcome })
        else setLink(outcome)
      } else setSaid({ tone: "problem", words: words(result.error) })
      await router.invalidate()
    } finally {
      setBusy(false)
    }
  }
  return { busy, said, link, run }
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
