/** The top of the palette, the same before and after its list has arrived. */
import { Search, X } from "lucide-react"
import { type ReactNode, type RefCallback, useCallback } from "react"
import { Spinner } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"

export const fieldClass =
  "h-full min-w-0 flex-1 bg-transparent font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground"

export const Field = ({
  close,
  children,
}: {
  readonly close: () => void
  /** The field. It gets the focus as soon as it is there, with the cursor after what is typed. */
  readonly children: (ref: RefCallback<HTMLInputElement>) => ReactNode
}) => {
  const take = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true })
    input?.setSelectionRange(input.value.length, input.value.length)
  }, [])
  return (
    <div className="flex h-16 shrink-0 items-center gap-3.5 border-border border-b pr-2 pl-5 sm:pr-4 sm:pl-6">
      <Search aria-hidden="true" className="size-5 shrink-0" />
      {children(take)}
      <Button variant="ghost" size="bar" onClick={close}>
        <kbd className="max-sm:hidden">Esc</kbd>
        <X aria-hidden="true" className="size-5 sm:hidden" />
        <span className="sr-only">Close</span>
      </Button>
    </div>
  )
}

/** In the place of the list, or above it. */
export const Row = ({ busy = false, children }: { readonly busy?: boolean; readonly children: ReactNode }) => (
  <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-muted-foreground sm:px-6">
    {busy && <Spinner />}
    {children}
  </div>
)
