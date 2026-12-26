/** shadcn/ui's input on Base UI: a field, with room for a button at its end. */
import { Input as Base } from "@base-ui/react/input"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn.ts"

/** Around everything that is filled in, so that all of it is as high and shows the focus alike. */
export const frameClass =
  "flex items-stretch rounded-md border-[1.5px] border-input bg-background transition-[border-color,box-shadow] focus-within:border-ring focus-within:shadow-[0_0_0_3px_var(--ring)] hover:border-foreground has-aria-invalid:border-destructive has-aria-invalid:not-focus-within:shadow-[inset_0_0_0_1px_var(--destructive)]"

export const Input = ({
  end,
  className,
  ...props
}: Omit<Base.Props, "className"> & { readonly end?: ReactNode; readonly className?: string }) => (
  <div className={cn(frameClass, className)}>
    <Base
      className="h-11 min-w-0 flex-1 rounded-md bg-transparent px-3.5 outline-none placeholder:text-muted-foreground"
      {...props}
    />
    {end}
  </div>
)
