/**
 * The bottom bar of every step: back, which step of how many, and on. It is always in the same place, so the
 * next thing to do never has to be looked for, and it is green once the step is done.
 */
import { ArrowRight } from "lucide-react"
import { type ComponentProps, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react"
import { StateIcon } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { cn } from "../lib/cn.ts"
import { ariaKeys } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"
import { KeyHint } from "./run-button.tsx"

export const StepBar = ({
  place,
  problem = null,
  done,
  spreadsFrom,
  children,
}: {
  /** The left and the middle of the bar: <LessonPlace>. */
  readonly place: ReactNode
  readonly problem?: string | null
  readonly done: boolean
  /** The button that has just finished the step. The green comes from there, once. */
  readonly spreadsFrom?: RefObject<HTMLElement | null> | null
  /** The way on. */
  readonly children: ReactNode
}) => {
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const from = spreadsFrom?.current?.getBoundingClientRect()
    if (from === undefined || bar.current === null) return
    // A share of the bar, so the green still reaches both ends when the window changes afterwards.
    const share = (from.left + from.width / 2) / bar.current.offsetWidth
    bar.current.style.setProperty("--spread-from", `${Math.round(share * 1000) / 10}%`)
  }, [spreadsFrom])
  return (
    <div ref={bar} className={cn("step-bar", done && "on-done", done && spreadsFrom != null && "turns-done")}>
      {problem !== null && (
        <div className="col-span-full pt-3">
          <Problem>{problem}</Problem>
        </div>
      )}
      {place}
      <div className="justify-self-end">{children}</div>
    </div>
  )
}

/** The way on, with the key that does the same. */
export const OnwardButton = ({
  children,
  keyed = true,
  ...button
}: Pick<ComponentProps<typeof Button>, "variant" | "inactive" | "aria-busy" | "onClick"> & {
  readonly children: string
  /** Not while the key goes to something nearer, such as the next question of a quiz. */
  readonly keyed?: boolean
}) => {
  const { keyboard } = useVisitor()
  return (
    <Button {...button} className="max-sm:px-4" {...(keyed && { "aria-keyshortcuts": ariaKeys("next", keyboard) })}>
      <Onward>{children}</Onward>
      {/* Narrower than this, the key would push a long lesson's steps into what stands beside them. */}
      {keyed && <KeyHint of="next" className="max-lg:hidden" />}
    </Button>
  )
}

/** What a button that leads on says. On a phone there is no room for all of it, and it keeps its whole name. */
export const Onward = ({ children }: { readonly children: string }) => {
  const [first = "", ...rest] = children.split(" ")
  return (
    <>
      <span className="whitespace-nowrap">
        {first}
        {rest.length > 0 && <span className="max-sm:sr-only"> {rest.join(" ")}</span>}
      </span>
      <ArrowRight aria-hidden="true" className="size-4.5" />
    </>
  )
}

/** What went wrong. */
export const Problem = ({ children }: { readonly children: string }) => (
  <p role="alert" className="flex items-center gap-2 font-semibold leading-snug">
    <StateIcon is="failed" className="text-current" />
    {children}
  </p>
)

/** Short, calm and once: a check mark that draws itself, and what was achieved. */
export const Passed = ({ children, moving }: { readonly children: string; readonly moving: boolean }) => (
  <p className={cn("flex items-center gap-2.5 font-bold text-done-mark", moving && "settle")}>
    <StateIcon is="done" className={cn("size-6 text-current", moving && "draw-check")} />
    {children}
  </p>
)
