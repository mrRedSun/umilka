/**
 * shadcn/ui's tabs on Base UI, as a strip above what they switch. The arrow keys choose at once and stay
 * among the tabs.
 */
import { Tabs as Base } from "@base-ui/react/tabs"
import { type ReactNode, useRef } from "react"
import { cn } from "../../lib/cn.ts"

export const TabStrip = <Value extends string>({
  label,
  tabs,
  active,
  onSelect,
  className,
}: {
  readonly label: string
  readonly tabs: ReadonlyArray<{ readonly value: Value; readonly content: ReactNode }>
  readonly active: Value
  /** `clicked` with a mouse or a finger, not chosen with a key. */
  readonly onSelect: (value: Value, clicked: boolean) => void
  readonly className?: string
}) => {
  const clicked = useRef(false)
  return (
    <Base.Root value={active} onValueChange={(value: Value) => onSelect(value, clicked.current)}>
      <Base.List activateOnFocus aria-label={label} className={cn("flex overflow-x-auto", className)}>
        {tabs.map(({ value, content }) => (
          <Base.Tab
            key={value}
            value={value}
            // It is chosen when the button comes up, as any button. The focus, which chooses too, would
            // come with the button down.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              clicked.current = event.detail > 0
              event.currentTarget.focus()
            }}
            onKeyDown={() => {
              clicked.current = false
            }}
            className="relative h-11 shrink-0 rounded-md px-3 font-mono text-mono text-muted-foreground -outline-offset-3 transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:scale-x-0 after:rounded-full after:bg-current after:transition-[scale] after:duration-200 after:ease-out hover:text-foreground hover:after:scale-x-30 active:text-muted-foreground data-active:font-semibold data-active:text-foreground data-active:after:scale-x-100 motion-reduce:after:transition-none"
          >
            {content}
          </Base.Tab>
        ))}
      </Base.List>
    </Base.Root>
  )
}
