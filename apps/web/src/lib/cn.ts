import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

/** shadcn/ui's class helper: later utilities win over earlier ones. */
export const cn = (...inputs: ReadonlyArray<ClassValue>): string => twMerge(clsx(inputs))
