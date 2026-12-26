/** A button that does one thing at once, outside any form, and is busy until it is done. */
import { type ComponentProps, useState } from "react"
import { Button } from "./button.tsx"

export const ActionButton = ({
  act,
  inactive = false,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "type" | "aria-busy"> & {
  readonly act: () => Promise<unknown>
}) => {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      {...props}
      inactive={inactive || busy}
      aria-busy={busy || undefined}
      onClick={() => {
        setBusy(true)
        void act().finally(() => setBusy(false))
      }}
    />
  )
}
