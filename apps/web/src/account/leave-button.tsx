/** The way out to the identity provider: busy until the page is gone, with the reason below it when it stays. */
import { useState } from "react"
import { State } from "../components/state.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import type { ButtonVariant } from "../components/ui/button.tsx"
import type { Envelope } from "../server/call.ts"
import { leaveFor } from "./enter.ts"
import { generalWords } from "./words.ts"

export const LeaveButton = ({
  children,
  variant = "outline",
  begin,
}: {
  readonly children: string
  readonly variant?: ButtonVariant
  /** Asks the server where to go. */
  readonly begin: () => Promise<Envelope<{ readonly redirect: string }, Parameters<typeof generalWords>[0]>>
}) => {
  const [problem, setProblem] = useState<string | null>(null)
  const leave = async () => {
    setProblem(null)
    const result = await begin()
    setProblem(result.ok ? (await leaveFor(result.value.redirect)).form : generalWords(result.error))
  }
  return (
    <div>
      <ActionButton variant={variant} act={leave}>
        {children}
      </ActionButton>
      <p role="alert" className="mt-3 font-semibold text-destructive leading-snug empty:hidden">
        {problem !== null && <State is="failed">{problem}</State>}
      </p>
    </div>
  )
}
