/** What an admin does on the admin page: invite somebody, and look after everybody else's account. */
import { useRouter } from "@tanstack/react-router"
import { Redacted } from "effect"
import { useId, useState } from "react"
import { type Said, Section } from "../components/section.tsx"
import { Button } from "../components/ui/button.tsx"
import { ConfirmDialog } from "../components/ui/confirm-dialog.tsx"
import { createInvite, createReset, setDisabled } from "../server/admin-functions.ts"
import { call } from "../server/call.ts"
import { CreateInvite, CreateReset, type GetAccounts, SetDisabled } from "../server/contracts.ts"
import { generalWords } from "./words.ts"

export type Entry = (typeof GetAccounts.success.Type)[number]

/** Shown once, here. The server keeps only its hash, so nobody can see it again. */
const OneTimeLink = ({ url, about }: { readonly url: Redacted.Redacted<string>; readonly about: string }) => {
  const id = useId()
  const [copied, setCopied] = useState<"yes" | "no" | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(Redacted.value(url))
      setCopied("yes")
    } catch {
      // Plain http at another address has no clipboard. The field is there to copy from.
      setCopied("no")
    }
  }
  return (
    <div className="mt-4 max-w-xl rounded border border-border bg-surface px-4 py-3">
      <label htmlFor={id} className="font-semibold">
        The link
      </label>
      <p className="mt-1 text-muted-foreground text-sm">{about} It is shown here once: copy it now.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <input
          id={id}
          readOnly
          value={Redacted.value(url)}
          onFocus={(event) => event.currentTarget.select()}
          className="h-11 min-w-0 flex-1 rounded border border-border-strong bg-background px-3 font-mono text-sm"
        />
        <Button onClick={() => void copy()}>Copy</Button>
      </div>
      <p role="status" className="mt-1 min-h-5 text-sm">
        {copied === "yes"
          ? "Copied."
          : copied === "no"
            ? "This browser does not let the page copy. Select it and copy it."
            : ""}
      </p>
    </div>
  )
}

export const Invite = () => {
  const [role, setRole] = useState<"user" | "admin">("user")
  const [made, setMade] = useState<{ readonly url: Redacted.Redacted<string>; readonly role: string } | null>(null)
  const [said, setSaid] = useState<Said>(null)
  const make = async () => {
    setSaid(null)
    const result = await call(createInvite, CreateInvite, { role })
    if (!result.ok) return setSaid({ tone: "problem", words: generalWords(result.error) })
    setMade({ url: result.value.url, role })
  }
  return (
    <Section title="Invite somebody" said={said}>
      <p className="mt-2 max-w-prose">
        An invite link makes one account. Send it to the person it is for: whoever opens it first can use it.
      </p>
      <fieldset className="mt-4">
        <legend className="font-semibold">They will be</legend>
        {(
          [
            ["user", "A learner"],
            ["admin", "An admin, who can invite people and look after accounts"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="mt-2 flex items-center gap-2">
            <input type="radio" name="role" value={value} checked={role === value} onChange={() => setRole(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <Button variant="primary" className="mt-4" onClick={() => void make()}>
        Make an invite link
      </Button>
      {made !== null && (
        <OneTimeLink
          key={Redacted.value(made.url)}
          url={made.url}
          about={`For ${made.role === "admin" ? "an admin" : "a learner"}. It works once, for 7 days.`}
        />
      )}
    </Section>
  )
}

const state = (entry: Entry) =>
  [
    entry.role === "admin" ? "Admin" : "Learner",
    entry.disabled ? "disabled" : null,
    entry.totp ? "two-step sign-in on" : null,
  ]
    .filter((part) => part !== null)
    .join(", ")

const Account = ({ entry }: { readonly entry: Entry }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const [reset, setReset] = useState<Redacted.Redacted<string> | null>(null)
  const [asking, setAsking] = useState(false)
  const name = `${entry.displayName} (${entry.username})`

  const makeReset = async () => {
    setSaid(null)
    const result = await call(createReset, CreateReset, { userId: entry.id })
    if (result.ok) return setReset(result.value.url)
    setSaid({ tone: "problem", words: result.error._tag === "OwnAccount" ? ownWords : generalWords(result.error) })
  }
  const change = async (disabled: boolean) => {
    setAsking(false)
    setSaid(null)
    const result = await call(setDisabled, SetDisabled, { userId: entry.id, disabled })
    if (!result.ok) {
      return setSaid({
        tone: "problem",
        words: result.error._tag === "OwnAccount" ? ownWords : generalWords(result.error),
      })
    }
    setReset(null)
    setSaid({
      tone: "plain",
      words: disabled
        ? `${entry.displayName} is signed out everywhere and cannot sign in.`
        : `${entry.displayName} can sign in again.`,
    })
    await router.invalidate()
  }

  return (
    <li aria-label={name} className="border-border border-t py-4">
      <p>
        <strong className="font-semibold">{entry.displayName}</strong>{" "}
        <span className="text-muted-foreground">{entry.username}</span>
      </p>
      <p className="text-muted-foreground text-sm">{state(entry)}</p>
      {entry.you ? (
        <p className="mt-2 text-sm">This is you. Your own password and sign-in are on the settings page.</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-3">
          {!entry.disabled && (
            <Button size="small" onClick={() => void makeReset()}>
              Make a reset link
            </Button>
          )}
          {entry.disabled ? (
            <Button size="small" onClick={() => void change(false)}>
              Enable
            </Button>
          ) : (
            <Button size="small" onClick={() => setAsking(true)}>
              Disable
            </Button>
          )}
        </div>
      )}
      {said !== null && (
        <p role={said.tone === "problem" ? "alert" : "status"} className="mt-2 text-sm">
          {said.words}
        </p>
      )}
      {reset !== null && (
        <OneTimeLink
          url={reset}
          about={`It sets a new password for ${entry.username}, once, within an hour. Until then nothing changes.${entry.totp ? " Two-step sign-in stays on." : ""}`}
        />
      )}
      <ConfirmDialog
        open={asking}
        title={`Disable ${entry.displayName}?`}
        confirm="Disable"
        cancel="Keep"
        onConfirm={() => void change(true)}
        onClose={() => setAsking(false)}
      >
        They are signed out everywhere at once and cannot sign in until the account is enabled again. Their progress
        stays.
      </ConfirmDialog>
    </li>
  )
}

const ownWords = "Your own account is looked after on the settings page."

export const Everybody = ({ entries }: { readonly entries: ReadonlyArray<Entry> }) => (
  <Section title="Accounts">
    <ul className="mt-4">
      {entries.map((entry) => (
        <Account key={entry.id} entry={entry} />
      ))}
    </ul>
  </Section>
)
