/** shadcn/ui's Button on Base UI, with the weights this app needs. */
import { Button as BaseButton } from "@base-ui/react/button"
import { useHydrated } from "@tanstack/react-router"
import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps } from "react"
import { cn } from "../../lib/cn.ts"
import { Spinner } from "../state.tsx"

export const buttonVariants = cva(
  "relative inline-flex shrink-0 select-none items-center justify-center gap-2 font-bold aria-disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        /** One per screen: the next thing to do. */
        primary: "press rounded-full bg-primary text-primary-foreground [--press:var(--primary)]",
        /** One of a row, where a line around each would be too much. */
        ghost: "rounded-md text-foreground -outline-offset-2 transition-colors hover:bg-muted active:bg-border",
        outline: "press press-line rounded-full text-foreground",
        /** Takes something away. It is never the primary one. */
        danger: "press press-line rounded-full text-destructive",
        quiet:
          "rounded-sm text-foreground underline decoration-[1.5px] decoration-input underline-offset-4 transition-[text-decoration-color] hover:decoration-[2.5px] hover:decoration-current active:decoration-[1.5px] aria-disabled:opacity-60",
      },
      size: {
        /** In the header: as high as a finger needs, with room for its light under the pointer. */
        bar: "min-h-11 gap-2.5 px-3 font-semibold",
        default: "min-h-11 px-5 py-2 text-center leading-tight",
        /** The one thing to do on Home and on a course page. */
        large: "min-h-13 px-8 py-2 text-center leading-tight",
        small: "min-h-9 px-4 text-center leading-tight",
        inline: "min-h-9 text-left",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
)

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>

type ButtonProps = Omit<ComponentProps<"button">, "disabled" | "ref"> &
  VariantProps<typeof buttonVariants> & {
    /** Stays focusable, so the keyboard does not lose its place and screen readers can say why. */
    readonly inactive?: boolean
  }

export const Button = ({ className, variant, size, inactive = false, type, children, ...props }: ButtonProps) => {
  // Before React has taken over the server's page a click would be lost, or send a form by itself.
  const live = useHydrated()
  const waiting = inactive || !live
  const busy = props["aria-busy"] === true
  return (
    <BaseButton
      {...props}
      type={live ? (type ?? "button") : "button"}
      disabled={waiting}
      focusableWhenDisabled={waiting}
      className={cn(buttonVariants({ variant, size }), !live && "arriving", className)}
    >
      {busy && <Spinner className="absolute inset-0 m-auto size-5" />}
      {/* It keeps its width and its name while it is busy. */}
      {busy ? <span className="opacity-0">{children}</span> : children}
    </BaseButton>
  )
}
