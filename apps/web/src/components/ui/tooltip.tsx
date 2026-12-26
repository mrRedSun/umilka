/**
 * shadcn/ui's tooltip on Base UI, for eyes only: what it says is also the name of what it is about.
 * Within a provider, going from one to the next shows it at once.
 */
import { Tooltip as Base } from "@base-ui/react/tooltip"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn.ts"

export const TooltipProvider = ({ children }: { readonly children: ReactNode }) => (
  <Base.Provider delay={250}>{children}</Base.Provider>
)

export const Tooltip = ({
  trigger,
  children,
  side = "bottom",
  only,
}: {
  /** The element it is about. */
  readonly trigger: NonNullable<Base.Trigger.Props["render"]>
  readonly children: ReactNode
  readonly side?: "top" | "bottom"
  /** Classes that hide it where what it says can be read already. */
  readonly only?: string
}) => (
  <Base.Root disableHoverablePopup>
    <Base.Trigger render={trigger} />
    <Base.Portal>
      <Base.Positioner side={side} sideOffset={8} collisionPadding={8} className="z-50">
        <Base.Popup
          aria-hidden="true"
          className={cn(
            "floats max-w-80 origin-(--transform-origin) rounded-md bg-foreground px-3 py-1.5 font-semibold text-background",
            only,
          )}
        >
          {children}
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  </Base.Root>
)
