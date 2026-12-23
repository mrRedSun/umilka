/** One thing that is on or off, and takes effect at once. */
import { useHydrated } from "@tanstack/react-router"

export const Switch = ({
  label,
  on,
  onChange,
}: {
  readonly label: string
  readonly on: boolean
  readonly onChange: (on: boolean) => void
}) => {
  const live = useHydrated()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-disabled={!live || undefined}
      onClick={live ? () => onChange(!on) : undefined}
      className="group flex min-h-8 items-center gap-3"
    >
      <span className="flex h-4 w-7 shrink-0 items-center rounded-full border border-border-strong bg-background p-0.5 transition-colors group-aria-checked:border-primary group-aria-checked:bg-primary">
        <span className="size-2.5 rounded-full bg-border-strong transition-transform group-aria-checked:translate-x-3 group-aria-checked:bg-primary-foreground" />
      </span>
      {label}
    </button>
  )
}
