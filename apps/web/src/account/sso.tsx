/** Single sign-on on the account pages: the button that leads to the provider, and what came back. */
import { DisplayName, parseUsername } from "@workspace/domain"
import { Option, Schema } from "effect"
import { useState } from "react"
import { Field, Form, type Problems } from "../components/form.tsx"
import { Notice } from "../components/notice.tsx"
import { type Said, Section } from "../components/section.tsx"
import { Button } from "../components/ui/button.tsx"
import { beginSso, beginSsoLink, unlinkIdentity } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginSso, BeginSsoLink, UnlinkIdentity } from "../server/contracts.ts"
import type { WorkingLink } from "./link.tsx"
import { generalWords } from "./words.ts"

/** What /auth/sso can say on the way back, by the name in `?sso=`. */
export const ssoProblems = [
  "failed",
  "unavailable",
  "rate-limited",
  "username-taken",
  "identity-taken",
  "link-invalid",
  "forbidden",
  "linked",
] as const
export type SsoSaid = (typeof ssoProblems)[number]

/** For a route's validateSearch: the one value `?sso=` may have, or nothing. */
export const ssoSearch = (value: unknown): { sso?: SsoSaid } =>
  ssoProblems.find((known) => known === value) === undefined ? {} : { sso: value as SsoSaid }

export const ssoWords = (said: SsoSaid, label: string): string => {
  switch (said) {
    case "failed":
      return `${label} did not sign you in here. If you have an account, try again or use your password.`
    case "unavailable":
      return `${label} is not answering. Try again in a while.`
    case "rate-limited":
      return "Too many tries. Try again in a minute."
    case "username-taken":
      return "That username is taken. Choose another and try again."
    case "identity-taken":
      return `Your ${label} identity belongs to another account here already.`
    case "link-invalid":
      return "This link does not work any more. Ask whoever sent it for a new one."
    case "forbidden":
      return `An admin links ${label} only after signing in with it.`
    case "linked":
      return `Linked. You can sign in with ${label} from now on.`
  }
}

/** The browser leaves for the provider: a new page, as after any sign-in. */
const go = (redirect: string): Promise<never> => {
  window.location.assign(redirect)
  return new Promise(() => {})
}

export const SsoSignIn = ({ label, to }: { readonly label: string; readonly to: string | null }) => {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    setProblem(null)
    const result = await call(beginSso, BeginSso, { intent: "sign-in", to })
    if (result.ok) return go(result.value.redirect)
    setBusy(false)
    const error = result.error
    setProblem(
      error._tag === "SsoUnavailable"
        ? ssoWords("unavailable", label)
        : error._tag === "LinkInvalid" || error._tag === "UsernameTaken"
          ? ssoWords("failed", label)
          : generalWords(error),
    )
  }
  return (
    <div className="mt-6">
      {/* Outline: the password form below has the page's one primary button. */}
      <Button inactive={busy} aria-busy={busy || undefined} onClick={() => void start()}>
        Sign in with {label}
      </Button>
      {problem !== null && (
        <Notice tone="problem" className="mt-4 max-w-md">
          {problem}
        </Notice>
      )}
    </div>
  )
}

const decodeName = Schema.decodeUnknownOption(DisplayName)

/** An account from an invite or the setup link, with the provider instead of a password. */
export const SsoJoin = ({
  link,
  purpose,
  label,
}: {
  readonly link: WorkingLink
  readonly purpose: "invite" | "setup"
  readonly label: string
}) => {
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    const displayName = decodeName(value("name").trim())
    const username = parseUsername(value("username"))
    if (Option.isNone(displayName) || Option.isNone(username)) {
      return {
        ...(Option.isNone(displayName) ? { name: "Write the name you want to see here, up to 64 characters." } : {}),
        ...(Option.isNone(username)
          ? {
              username:
                "Use 2 to 32 characters: a to z, digits, dots, dashes and underscores, a letter or digit first.",
            }
          : {}),
      }
    }
    const result = await call(beginSso, BeginSso, {
      ...{ intent: "join", token: link.token, purpose },
      ...{ displayName: displayName.value, username: username.value },
    })
    if (result.ok) return go(result.value.redirect)
    if (result.error._tag === "UsernameTaken") return { username: "That name is taken. Choose another." }
    if (result.error._tag === "SsoUnavailable") return { form: ssoWords("unavailable", label) }
    if (result.error._tag !== "LinkInvalid") return { form: generalWords(result.error) }
    link.onInvalid()
    return null
  }
  return (
    <Section title={`Or use ${label}`}>
      <p className="mt-2 max-w-prose">No password here: you sign in with {label}.</p>
      <Form send={send} submit={`Continue with ${label}`}>
        <Field name="name" label="Your name" autoComplete="name" autoCapitalize="words" hint="Only you see it." />
        <Field name="username" label="Username" autoComplete="username" hint="It cannot be changed." />
      </Form>
    </Section>
  )
}

export interface LinkedIdentity {
  readonly issuer: string
  readonly subject: string
  readonly linkedAt: number
}

const hostOf = (issuer: string) => URL.parse(issuer)?.host ?? issuer

export const SsoIdentities = ({
  label,
  identities,
  said: arrived,
  onChange,
}: {
  readonly label: string
  readonly identities: ReadonlyArray<LinkedIdentity>
  /** What /auth/sso said on the way back. */
  readonly said: SsoSaid | null
  readonly onChange: () => Promise<void>
}) => {
  const [said, setSaid] = useState<Said>(
    arrived === null ? null : { tone: arrived === "linked" ? "plain" : "problem", words: ssoWords(arrived, label) },
  )
  const link = async () => {
    setSaid(null)
    const result = await call(beginSsoLink, BeginSsoLink, {})
    if (result.ok) return go(result.value.redirect)
    const words =
      result.error._tag === "SsoUnavailable"
        ? ssoWords("unavailable", label)
        : result.error._tag === "Forbidden"
          ? ssoWords("forbidden", label)
          : generalWords(result.error)
    setSaid({ tone: "problem", words })
  }
  const unlink = async (identity: LinkedIdentity) => {
    setSaid(null)
    const result = await call(unlinkIdentity, UnlinkIdentity, { issuer: identity.issuer, subject: identity.subject })
    if (!result.ok) {
      const words =
        result.error._tag === "LastWayIn"
          ? `It is the only way into your account. Set a password or link another identity first.`
          : result.error._tag === "Forbidden"
            ? `An admin unlinks ${label} only after signing in with it.`
            : generalWords(result.error)
      return setSaid({ tone: "problem", words })
    }
    setSaid({ tone: "plain", words: `Unlinked. ${label} no longer signs you in here.` })
    await onChange()
  }
  return (
    <Section title={label} said={said}>
      {identities.length === 0 ? (
        <p className="mt-2 max-w-prose">Not linked. Link it to sign in with {label} instead of your password.</p>
      ) : (
        <ul className="mt-2">
          {identities.map((identity) => (
            <li key={`${identity.issuer} ${identity.subject}`} className="mt-2 flex flex-wrap items-center gap-3">
              <span>
                Linked to your identity at {hostOf(identity.issuer)}, since{" "}
                {new Date(identity.linkedAt).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" })}.
              </span>
              <Button size="small" onClick={() => void unlink(identity)}>
                Unlink
              </Button>
            </li>
          ))}
        </ul>
      )}
      {identities.length === 0 && (
        <Button className="mt-4" onClick={() => void link()}>
          Link {label}
        </Button>
      )}
    </Section>
  )
}
