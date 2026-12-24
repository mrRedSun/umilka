/** The second step of signing in, on and off. Either way a code proves that the app is at hand. */
import { useRouter } from "@tanstack/react-router"
import { Redacted } from "effect"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { Field, Form, type Problems } from "../components/form.tsx"
import { QrCode } from "../components/qr-code.tsx"
import { type Said, SaidNotice } from "../components/said.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import { Button } from "../components/ui/button.tsx"
import { Dialog } from "../components/ui/dialog.tsx"
import { useReturnFocus } from "../components/ui/focus.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { beginTotp, confirmTotp, disableTotp } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginTotp, ConfirmTotp, DisableTotp } from "../server/contracts.ts"
import { generalWords, wrongCode } from "./words.ts"

const changedElsewhere: Said = {
  tone: "plain",
  words: "This was changed in another window. Here is how it is now.",
}

const turned = {
  on: "From now on, signing in needs a code from your app too.",
  off: "Signing in needs your password alone.",
} as const

export const TwoSteps = ({ on }: { readonly on: boolean }) => {
  const router = useRouter()
  const [said, setSaid] = useState<Said>(null)
  const [offered, setOffered] = useState<Redacted.Redacted<string> | null>(null)
  const [leaving, setLeaving] = useState(false)

  const show = async (next: Said) => {
    await router.invalidate()
    setOffered(null)
    setLeaving(false)
    setSaid(next)
  }
  const begin = async () => {
    setSaid(null)
    const result = await call(beginTotp, BeginTotp, {})
    if (result.ok) return setOffered(result.value.otpauthUri)
    if (result.error._tag === "TotpChanged") return show(changedElsewhere)
    setSaid({ tone: "problem", words: generalWords(result.error) })
  }
  const sendCode =
    (turn: "on" | "off") =>
    async (value: (name: string) => string): Promise<Problems | null> => {
      const input = { code: value("code").trim().slice(0, 16) }
      const result = await (turn === "on"
        ? call(confirmTotp, ConfirmTotp, input)
        : call(disableTotp, DisableTotp, input))
      if (result.ok) {
        await show({ tone: "plain", words: turned[turn] })
        return null
      }
      if (result.error._tag === "SignInFailed") return { code: wrongCode }
      if (result.error._tag !== "TotpChanged") return { form: generalWords(result.error) }
      await show(changedElsewhere)
      return null
    }
  const askToLeave = () => {
    setSaid(null)
    setLeaving(true)
  }
  useReturnFocus(leaving)
  usePageActions(
    offered !== null
      ? []
      : [
          on
            ? { title: "Turn off two-step sign-in", run: askToLeave }
            : { title: "Turn on two-step sign-in", run: () => void begin() },
        ],
  )

  return (
    <>
      <SaidNotice said={said} />
      {offered !== null ? (
        <Offer uri={Redacted.value(offered)}>
          <Form
            send={sendCode("on")}
            submit="Turn on"
            className="mt-0"
            more={<NotNow onClick={() => setOffered(null)} />}
          >
            <Code />
          </Form>
        </Offer>
      ) : on ? (
        <>
          <p>On. Signing in needs a code from your authenticator app.</p>
          <Button variant="danger" className="mt-4" onClick={askToLeave}>
            Turn off
          </Button>
        </>
      ) : (
        <>
          <p>Off. Your password alone is enough to sign in.</p>
          <ActionButton className="mt-4" act={begin}>
            Turn on
          </ActionButton>
        </>
      )}
      <Dialog open={leaving} onOpenChange={setLeaving} title="Turn off two-step sign-in?" finalFocus={false}>
        <p className="mt-3 text-muted-foreground">
          Whoever learns your password can then sign in as you. To turn it off, enter a code from your app.
        </p>
        <Form
          send={sendCode("off")}
          submit="Turn off"
          submitVariant="danger"
          className="mt-3"
          more={<NotNow onClick={() => setLeaving(false)} />}
        >
          <Code />
        </Form>
      </Dialog>
    </>
  )
}

const Code = () => (
  <Field name="code" label="Code" autoComplete="one-time-code" inputMode="numeric" hint="Six digits from the app." />
)

const NotNow = ({ onClick }: { readonly onClick: () => void }) => (
  <Button variant="quiet" onClick={onClick}>
    Cancel
  </Button>
)

/** The secret in three forms: for a camera, for this device, and for typing. */
const Offer = ({ uri, children }: { readonly uri: string; readonly children: ReactNode }) => {
  const start = useRef<HTMLParagraphElement>(null)
  // The button that asked for it is gone.
  useEffect(() => start.current?.focus(), [])
  const key = new URL(uri).searchParams.get("secret") ?? ""
  return (
    <div className="settle grid gap-x-10 gap-y-6 sm:grid-cols-[auto_minmax(0,1fr)]">
      <QrCode text={uri} label="QR code for your authenticator app" />
      <div className="max-w-md">
        <p ref={start} tabIndex={-1} className="outline-none">
          Scan this with an authenticator app, or{" "}
          <a href={uri} className="link">
            open it in the app on this device
          </a>
          . Then enter the code the app shows.
        </p>
        <p className="mt-3">
          Or type this key into the app:{" "}
          <code className="break-words font-mono">{(key.match(/.{1,4}/g) ?? []).join(" ")}</code>
        </p>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  )
}
