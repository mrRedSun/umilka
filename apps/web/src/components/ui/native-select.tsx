/** shadcn/ui's native select: the browser's own list, in the frame of our input. */
import type { ComponentProps } from "react"
import { cn } from "../../lib/cn.ts"

export const NativeSelect = ({ className, ...props }: ComponentProps<"select">) => (
  <select
    className={cn(
      "h-[calc(2.75rem+3px)] w-full rounded-md border-[1.5px] border-input bg-background px-3 text-foreground outline-none transition-[border-color,box-shadow] hover:border-foreground focus:border-ring focus:shadow-[0_0_0_3px_var(--ring)]",
      className,
    )}
    {...props}
  />
)
