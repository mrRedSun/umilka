/**
 * Something that was just done, said for a few seconds above the bottom bar, with a way to take it back.
 * Base UI's toast in the place of the one shadcn/ui names, which writes a <style> element that our
 * content security policy blocks.
 */
import { Toast as Base } from "@base-ui/react/toast"
import { X } from "lucide-react"

const manager = Base.createToastManager()

export const toast = (title: string, undo?: { readonly label: string; readonly go: () => void }): void => {
  // One at a time: the news before is old.
  manager.close()
  const id = manager.add({
    title,
    ...(undo === undefined
      ? {}
      : {
          actionProps: {
            children: undo.label,
            onClick: () => {
              manager.close(id)
              undo.go()
            },
          },
        }),
  })
}

/** For when what it says is no longer true. */
export const dismissToast = (): void => manager.close()

const Toasts = () => {
  const { toasts } = Base.useToastManager()
  return toasts.map((each) => (
    <Base.Root
      key={each.id}
      toast={each}
      swipeDirection={["down", "left", "right"]}
      // F6 leads to all of them, which is to the one there is.
      className="floats col-start-1 row-start-1 flex min-h-13 w-fit max-w-full items-center justify-self-center rounded-lg bg-foreground py-1 pr-1 pl-5 font-semibold text-background [--floats-shift:12px] outline-offset-3 [--ring:var(--background)] group-focus-visible/toasts:outline-3 group-focus-visible/toasts:outline-foreground group-focus-visible/toasts:outline-solid data-swiping:translate-(--toast-swipe-movement-y) data-swiping:transition-none"
    >
      <Base.Title render={<p />} className="py-2 font-semibold leading-snug" />
      <Base.Action className="ml-4 min-h-9 rounded-sm font-bold underline decoration-[1.5px] underline-offset-4 -outline-offset-1 hover:decoration-[2.5px] active:opacity-80" />
      <Base.Close
        aria-label="Close"
        className="ml-2 grid size-11 shrink-0 place-items-center rounded-md -outline-offset-3 hover:bg-background/15 active:bg-background/25"
      >
        <X aria-hidden="true" className="size-4.5" />
      </Base.Close>
    </Base.Root>
  ))
}

export const Toaster = () => (
  <Base.Provider toastManager={manager} limit={1} timeout={6_000}>
    <Base.Portal>
      <Base.Viewport className="group/toasts pointer-events-none fixed inset-x-4 bottom-[calc(var(--bar)+var(--above-bar,0rem)+1rem)] z-30 grid outline-none *:pointer-events-auto">
        <Toasts />
      </Base.Viewport>
    </Base.Portal>
  </Base.Provider>
)
