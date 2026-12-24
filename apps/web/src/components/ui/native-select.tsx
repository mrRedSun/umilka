/** shadcn/ui's native select: the browser's own list, in the frame of our input. */
import type { ComponentProps } from "react"
import { frameClass } from "./input.tsx"

export const NativeSelect = (props: Omit<ComponentProps<"select">, "className">) => (
  <div className={frameClass}>
    <select className="h-11 min-w-0 flex-1 rounded-md bg-transparent px-3 text-foreground outline-none" {...props} />
  </div>
)
