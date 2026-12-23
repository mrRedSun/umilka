/** /account: the learner's own password, authenticator app and sessions. */
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Redacted } from "effect"
import { type ReactNode, useState } from "react"
import { enter } from "../account/enter.ts"
import { NewPasswordField, passwordProblem } from "../account/new-password.tsx"
import { needAccounts, toSignIn } from "../account/visitor.ts"
import { generalWords, wrongCode } from "../account/words.ts"
import { Field, Form, KnownUsername, type Problems } from "../components/form.tsx"
import { Notice } from "../components/notice.tsx"
import { QrCode } from "../components/qr-code.tsx"
import { Page } from "../components/shell.tsx"
import { Button } from "../components/ui/button.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { plural } from "../lib/plural.ts"
import {
  beginTotp,
  changePassword,
  confirmTotp,
  disableTotp,
  getAccount,
  signOut,
  signOutOthers,
} from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import {
  BeginTotp,
  ChangePassword,
  ConfirmTotp,
  DisableTotp,
  GetAccount,
  SignOut,
  SignOutOthers,
} from "../server/contracts.ts"

export const Route = createFileRoute("/account")({
  loader: async ({ location }) => {
    await needAccounts()
    const result = await call(getAccount, GetAccount, {})
    if (result.ok) return result.value
    if (result.error._tag === "Unauthenticated") throw toSignIn(location)
    throw new Error("the account could not be loaded")
  },
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Your account") }] }),
  component: Account,
})

/** What a section says after it did something, until it does something else. */
type Said = { readonly tone: "plain" | "problem"; readonly words: string } | null

const Section = ({
  title,
  said,
  children,
}: {
  readonly title: string
  readonly said: Said
  readonly children: ReactNode
}) => (
  <section aria-label={title} className="mt-12">
    <h2 className="font-semibold text-xl">{title}</h2>
    {said !== null && (
      <Notice tone={said.tone} className="mt-4 max-w-md">
        {said.words}
      </Notice>
    )}
    {children}
  </section>
)

function Account() {
  const { username, displayName, totp, otherSessions } = Route.useLoaderData()
  return (
    <Page>
      <h1 className="font-semibold text-3xl">Your account</h1>
      <p className="mt-3">
        {displayName}, signed in as <strong className="font-semibold">{username}</strong>.
      </p>
      <Sessions others={otherSessions} />
      <Password username={username} />
      <TwoSteps on={totp} />
    </Page>
  )
}

const Sessions = ({ others }: { readonly others: number }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const leave = async () => {
    const result = await call(signOut, SignOut, {})
    if (result.ok) return enter("/sign-in")
    setSaid({ tone: "problem", words: generalWords(result.error) })
  }
  const endOthers = async () => {
    const result = await call(signOutOthers, SignOutOthers, {})
    if (!result.ok) return setSaid({ tone: "problem", words: generalWords(result.error) })
    setSaid({ tone: "plain", words: "Every other browser is signed out." })
    await router.invalidate()
  }
  return (
    <Section title="Where you are signed in" said={said}>
      <p className="mt-2">
        {others === 0 ? "In this browser only." : `In this browser and ${plural(others, "other")}.`}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={() => void leave()}>Sign out</Button>
        {others > 0 && <Button onClick={() => void endOthers()}>Sign out everywhere else</Button>}
      </div>
    </Section>
  )
}

const Password = ({ username }: { readonly username: string }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  /** A new form for every change, so no password stays in a field. */
  const [round, setRound] = useState(0)
  const send = async (value: (name: string) => string): Promise<Problems | null> => {
    setSaid(null)
    const [current, next] = [value("current"), value("password")]
    const problem = passwordProblem(next)
    if (problem !== null) return { password: problem }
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
    <Section title="Password" said={said}>
      <Form key={round} send={send} submit="Change password" className="mt-0">
        <KnownUsername username={username} />
        <Field name="current" label="Current password" type="password" autoComplete="current-password" />
        <NewPasswordField label="New password" />
      </Form>
    </Section>
  )
}

const TwoSteps = ({ on }: { readonly on: boolean }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const [offered, setOffered] = useState<Redacted.Redacted<string> | null>(null)

  const changedElsewhere = "This was changed in another window. Here is how it is now."
  const show = async (next: Said) => {
    setOffered(null)
    setSaid(next)
    await router.invalidate()
  }
  const begin = async () => {
    setSaid(null)
    const result = await call(beginTotp, BeginTotp, {})
    if (result.ok) return setOffered(result.value.otpauthUri)
    if (result.error._tag === "TotpChanged") return show({ tone: "plain", words: changedElsewhere })
    setSaid({ tone: "problem", words: generalWords(result.error) })
  }
  const codeForm =
    (turn: "on" | "off") =>
    async (value: (name: string) => string): Promise<Problems | null> => {
      setSaid(null)
      const input = { code: value("code").trim().slice(0, 16) }
      const result = await (turn === "on"
        ? call(confirmTotp, ConfirmTotp, input)
        : call(disableTotp, DisableTotp, input))
      if (result.ok) {
        const words =
          turn === "on"
            ? "From now on, signing in needs a code from your app too."
            : "Signing in needs your password alone."
        await show({ tone: "plain", words })
        return null
      }
      if (result.error._tag === "SignInFailed") return { code: wrongCode }
      if (result.error._tag !== "TotpChanged") return { form: generalWords(result.error) }
      await show({ tone: "plain", words: changedElsewhere })
      return null
    }
  const code = (
    <Field name="code" label="Code" autoComplete="one-time-code" inputMode="numeric" hint="Six digits from the app." />
  )

  return (
    <Section title="Two-step sign-in" said={said}>
      {on ? (
        <>
          <p className="mt-2 max-w-prose">
            On. Signing in needs a code from your authenticator app. To turn it off, enter one.
          </p>
          <Form key="off" send={codeForm("off")} submit="Turn off" className="mt-0">
            {code}
          </Form>
        </>
      ) : offered === null ? (
        <>
          <p className="mt-2 max-w-prose">
            Off. With an authenticator app, somebody who learns your password still cannot sign in.
          </p>
          <Button className="mt-4" onClick={() => void begin()}>
            Turn on
          </Button>
        </>
      ) : (
        <Offer uri={Redacted.value(offered)}>
          <Form key="on" send={codeForm("on")} submit="Turn on" className="mt-0">
            {code}
          </Form>
        </Offer>
      )}
    </Section>
  )
}

/** The secret in three forms: for a camera, for this device, and for typing. */
const Offer = ({ uri, children }: { readonly uri: string; readonly children: ReactNode }) => {
  const key = new URL(uri).searchParams.get("secret") ?? ""
  return (
    <div className="mt-2 max-w-prose space-y-4">
      <p>
        Scan this with an authenticator app, or{" "}
        <a href={uri} className="link">
          open it in the app on this device
        </a>
        . Then enter the code the app shows.
      </p>
      <QrCode text={uri} label="QR code for your authenticator app" />
      <p>
        Or type this key into the app:{" "}
        <code className="break-words font-mono">{(key.match(/.{1,4}/g) ?? []).join(" ")}</code>
      </p>
      {children}
    </div>
  )
}
