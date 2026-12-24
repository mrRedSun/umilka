/** Signs in at the identity provider. `to` is where the visitor goes after that. */
import type { ButtonVariant } from "../components/ui/button.tsx"
import { beginSignOn } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { BeginSignOn } from "../server/contracts.ts"
import { LeaveButton } from "./leave-button.tsx"

export const SignOn = ({
  label,
  to,
  variant = "primary",
}: {
  readonly label: string
  readonly to: string
  /** Not "primary" beside a form with a password. */
  readonly variant?: ButtonVariant
}) => (
  <LeaveButton variant={variant} begin={() => call(beginSignOn, BeginSignOn, { to })}>
    {`Sign in with ${label}`}
  </LeaveButton>
)
