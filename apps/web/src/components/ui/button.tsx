/** shadcn/ui's Button, with the three weights this app needs. */
import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps } from "react"
import { cn } from "../../lib/cn.ts"

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded font-semibold transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-55",
  {
    variants: {
      variant: {
        /** One per screen: the next thing to do. */
        primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline: "border border-border-strong bg-background text-foreground hover:bg-surface",
        quiet: "text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground",
      },
      size: {
        default: "h-11 px-5 text-base",
        small: "h-8 px-3 text-sm",
        inline: "h-8 px-0 text-sm font-normal",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
)

type ButtonProps = Omit<ComponentProps<"button">, "disabled"> &
  VariantProps<typeof buttonVariants> & {
    /** Stays focusable, so the keyboard does not lose its place and screen readers can say why. */
    readonly inactive?: boolean
  }

export const Button = ({ className, variant, size, inactive = false, onClick, type, ...props }: ButtonProps) => (
  <button
    type={type ?? "button"}
    className={cn(buttonVariants({ variant, size }), className)}
    aria-disabled={inactive || undefined}
    onClick={inactive ? (event) => event.preventDefault() : onClick}
    {...props}
  />
)
