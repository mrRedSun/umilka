import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** The text sizes of styles.css, which look like colours to it. */
const merge = extendTailwindMerge({ extend: { theme: { text: ["heading", "title", "mono"] } } })

/** shadcn/ui's class helper: later utilities win over earlier ones. */
export const cn = (...inputs: ReadonlyArray<ClassValue>): string => merge(clsx(inputs))
