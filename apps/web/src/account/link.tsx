/** What the setup, invite and reset pages share: the token in the address, and links that do not work. */
import { useLocation } from "@tanstack/react-router"
import { Redacted } from "effect"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Message, Page } from "../components/shell.tsx"
import { Button } from "../components/ui/button.tsx"
import { inspectLink } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { InspectLink } from "../server/contracts.ts"
import { generalWords } from "./words.ts"

type State =
  | { readonly _tag: "Checking" }
  | {
      readonly _tag: "Works"
      readonly token: Redacted.Redacted<string>
      readonly username: string | null
      readonly password: boolean
    }
  | { readonly _tag: "Invalid" }
  | { readonly _tag: "Failed"; readonly words: string }

export interface WorkingLink {
  readonly token: Redacted.Redacted<string>
  /** Whose password a reset link sets. */
  readonly username: string | null
  /** False: the account has to begin with single sign-on. */
  readonly password: boolean
  /** Somebody used it since. */
  readonly onInvalid: () => void
}

/**
 * The token is after the `#`, so the browser sent it to nobody. It is posted from here, first to ask
 * whether the link works, so that nobody fills in a form for nothing.
 */
export const WithLink = ({
  purpose,
  newLink,
  children,
}: {
  readonly purpose: "invite" | "setup" | "reset"
  /** How to get another one. */
  readonly newLink: string
  readonly children: (link: WorkingLink) => ReactNode
}) => {
  const hash = useLocation({ select: (location) => location.hash })
  const [state, setState] = useState<State>({ _tag: "Checking" })
  const onInvalid = useCallback(() => setState({ _tag: "Invalid" }), [])

  const check = useCallback(async () => {
    setState({ _tag: "Checking" })
    const token = Redacted.make(hash.replace(/^#/, ""))
    const length = Redacted.value(token).length
    if (length === 0 || length > 64) return onInvalid()
    const result = await call(inspectLink, InspectLink, { token, purpose })
    if (result.ok) return setState({ _tag: "Works", token, ...result.value })
    if (result.error._tag === "LinkInvalid") return onInvalid()
    setState({ _tag: "Failed", words: generalWords(result.error) })
  }, [hash, purpose, onInvalid])
  useEffect(() => void check(), [check])

  switch (state._tag) {
    case "Checking":
      return (
        <Page>
          <p role="status">Checking your link.</p>
        </Page>
      )
    case "Works":
      return <Page>{children({ ...state, onInvalid })}</Page>
    case "Invalid":
      return (
        <Message title="This link does not work" action={null}>
          <p role="alert">It may have been used already, or be too old, or be incomplete. {newLink}</p>
        </Message>
      )
    case "Failed":
      return (
        <Message
          title="The link could not be checked"
          action={
            <Button variant="primary" onClick={() => void check()}>
              Try again
            </Button>
          }
        >
          <p role="alert">{state.words}</p>
        </Message>
      )
  }
}
