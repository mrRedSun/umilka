/** shadcn/ui's switch on Base UI: one thing that is on or off, and takes effect at once. */
import { Switch as Base } from "@base-ui/react/switch"
import { useHydrated } from "@tanstack/react-router"

const row = "group flex min-h-11 items-center gap-4 rounded-md text-left font-semibold aria-disabled:cursor-not-allowed"

/** The word says the same as the position. A screen reader hears it from the switch itself. */
const Look = ({ label, on }: { readonly label: string; readonly on: boolean }) => (
  <>
    {label}
    <span aria-hidden="true" className="flex items-center gap-2 font-normal text-muted-foreground">
      <span className="flex h-7 w-13 shrink-0 items-center rounded-full border-2 border-input p-[3px] transition-colors duration-150 group-hover:border-foreground group-aria-checked:border-primary group-aria-checked:bg-primary">
        <span className="size-[18px] rounded-full bg-foreground transition-[translate,scale,background-color] duration-200 ease-tug group-active:scale-90 group-aria-checked:translate-x-6 group-aria-checked:bg-primary-foreground motion-reduce:transition-none" />
      </span>
      <span className="w-7">{on ? "On" : "Off"}</span>
    </span>
  </>
)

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
  const look = <Look label={label} on={on} />
  // Base UI's has an input with a style attribute, which our content security policy refuses in the
  // server's HTML. So the server sends the same button without it.
  if (!live) {
    return (
      <button type="button" role="switch" aria-checked={on} aria-disabled="true" className={row}>
        {look}
      </button>
    )
  }
  return (
    <Base.Root nativeButton render={<button type="button" />} checked={on} onCheckedChange={onChange} className={row}>
      {look}
    </Base.Root>
  )
}
