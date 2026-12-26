/** shadcn/ui's dropdown menu on Base UI: a button, and what it opens. */
import { Menu as Base } from "@base-ui/react/menu"
import { Check } from "lucide-react"
import { type ReactNode, useState } from "react"
import { cn } from "../../lib/cn.ts"

export const Menu = ({
  trigger,
  children,
  align = "end",
}: {
  /** The element that opens it, such as a <Button>. */
  readonly trigger: NonNullable<Base.Trigger.Props["render"]>
  readonly children: ReactNode
  readonly align?: "start" | "center" | "end"
}) => {
  // Beside its button, so it stays in the landmark that has the button.
  const [place, setPlace] = useState<HTMLElement | null>(null)
  return (
    <Base.Root>
      <Base.Trigger render={trigger} />
      <span ref={setPlace} className="contents" />
      {/* No box of its own: in a row with gaps an empty one would push the button aside. */}
      <Base.Portal container={place} className="contents">
        <Base.Positioner align={align} sideOffset={8} className="z-50 outline-none">
          <Base.Popup className="floats max-h-(--available-height) min-w-56 max-w-(--available-width) origin-(--transform-origin) overflow-y-auto rounded-lg border-[1.5px] border-foreground bg-background p-1.5 text-foreground outline-none">
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}

const item =
  "flex min-h-11 cursor-pointer select-none items-center gap-3 rounded-md px-3 font-semibold outline-none data-highlighted:bg-muted data-disabled:cursor-not-allowed data-disabled:opacity-55 active:bg-border"

export const MenuItem = ({
  className,
  ...props
}: Omit<Base.Item.Props, "className"> & { readonly className?: string }) => (
  <Base.Item className={cn(item, className)} {...props} />
)

/** Goes to another page. `render` is the router's link. */
export const MenuLink = ({
  className,
  ...props
}: Omit<Base.LinkItem.Props, "className"> & { readonly className?: string }) => (
  <Base.LinkItem closeOnClick className={cn(item, className)} {...props} />
)

/** One of several that exclude each other. Choosing leaves the menu open, so its effect can be seen. */
export const MenuChoice = <Value extends string>({
  label,
  value,
  onChange,
  options,
}: {
  readonly label: string
  readonly value: Value
  readonly onChange: (value: Value) => void
  readonly options: ReadonlyArray<{ readonly value: Value; readonly content: ReactNode }>
}) => (
  <Base.RadioGroup value={value} onValueChange={(next: Value) => onChange(next)} aria-label={label}>
    {options.map((option) => (
      <Base.RadioItem key={option.value} value={option.value} className={item}>
        {option.content}
        <Base.RadioItemIndicator className="ml-auto">
          <Check aria-hidden="true" className="size-4.5" />
        </Base.RadioItemIndicator>
      </Base.RadioItem>
    ))}
  </Base.RadioGroup>
)

export const MenuSeparator = () => <Base.Separator className="mx-3 my-1.5 h-px bg-border" />
