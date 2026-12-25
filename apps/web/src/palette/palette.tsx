/**
 * The palette: one field that finds lessons, steps and actions. This part is on every page and is small:
 * the key that opens it, the dialog, and a field that takes what is typed at once. What finds and lists
 * is loaded when somebody opens it (finder.tsx).
 */
import { useParams } from "@tanstack/react-router"
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { Button } from "../components/ui/button.tsx"
import { Dialog } from "../components/ui/dialog.tsx"
import { isPressed } from "../lib/keyboard.ts"
import { isBehindDialog, startOfPage } from "../lib/page-start.ts"
import { useVisitor } from "../lib/visitor.ts"
import type { Entry } from "./entries.ts"
import { Field, fieldClass, Row } from "./field.tsx"
import type { FinderProps } from "./finder.tsx"
import { rememberFocus } from "./focus.ts"
import { forgetUnlessJoined } from "./kept.ts"
import { pageActions } from "./page-actions.ts"

/** There Enter with a modifier is the browser's: it opens the link elsewhere, or saves what is behind it. */
const isOnLink = (): boolean => document.activeElement?.closest("a[href]") != null

const Palette = createContext({ show: () => {} })
export const usePalette = () => useContext(Palette)

let finder: Promise<ComponentType<FinderProps>> | null = null
export const loadFinder = (): Promise<ComponentType<FinderProps>> => {
  finder ??= import("./finder.tsx").then(
    ({ Finder }) => Finder,
    (cause: unknown) => {
      finder = null
      throw cause
    },
  )
  return finder
}

export const PaletteProvider = ({ children }: { readonly children: ReactNode }) => {
  const { keyboard } = useVisitor()
  const [open, setOpen] = useState(false)
  /** Counted, so that one opened again while it still fades out begins anew. */
  const [opening, setOpening] = useState(0)
  const backToAsker = useRef(() => {})
  const { courseId, lessonId } = useParams({ strict: false })
  useEffect(
    () => (courseId === undefined || lessonId === undefined ? undefined : () => forgetUnlessJoined(courseId)),
    [courseId, lessonId],
  )

  const [palette] = useState(() => ({
    show: () => {
      backToAsker.current = rememberFocus()
      setOpening((before) => before + 1)
      setOpen(true)
    },
  }))
  /** At once, so that no key typed after it goes nowhere. */
  const close = useCallback(() => {
    flushSync(() => setOpen(false))
    backToAsker.current()
  }, [])
  const choose = useCallback(
    ({ leaves, run }: Entry) => {
      if (!leaves) {
        close()
        return run()
      }
      flushSync(() => setOpen(false))
      // Also when it was the page or the step that is open already.
      void Promise.resolve(run()).then(startOfPage)
    },
    [close],
  )

  useEffect(() => {
    /**
     * The keys to another step. Neither the standard keys nor Vim mean anything by them, but Vim's `:` and `/`
     * lines take them for Enter. So the page takes them before anything in the editor sees them.
     */
    const onStepKey = (event: KeyboardEvent) => {
      const step = (["next", "back"] as const).find((shortcut) => isPressed(event, shortcut, keyboard))
      if (step === undefined || event.isComposing || isBehindDialog() || isOnLink()) return
      const action = pageActions().find(({ shortcut }) => shortcut === step)
      // In the editor they are used up also where there is nowhere to go, so that no command is carried out.
      if (action === undefined && !(event.target instanceof Element && event.target.closest(".cm-editor"))) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) action?.run()
    }
    // The code comes first: what the editor has used does not get here, or is marked as used.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if (isPressed(event, "palette", keyboard)) {
        if (!open && isBehindDialog()) return
        event.preventDefault()
        if (event.repeat) return
        return open ? close() : palette.show()
      }
      if (open || event.repeat || isBehindDialog()) return
      const action = pageActions().find(
        ({ shortcut }) => shortcut !== undefined && isPressed(event, shortcut, keyboard),
      )
      if (action === undefined || isOnLink()) return
      event.preventDefault()
      action.run()
    }
    /**
     * A menu takes the focus a frame after it has opened, also from a palette that came in between: Base UI cannot
     * be told not to. The page itself never takes the focus from a dialog (lib/page-start.ts).
     */
    const onFocusIn = ({ target, relatedTarget }: FocusEvent) => {
      if (open && target instanceof Element && target.closest('[role="menu"]') && relatedTarget instanceof HTMLElement)
        relatedTarget.focus()
    }
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("keydown", onStepKey, { capture: true })
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("keydown", onStepKey, { capture: true })
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [keyboard, open, palette, close])

  return (
    <Palette value={palette}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(next) => !next && close()}
        title="Search lessons, steps and actions"
        hideTitle
        finalFocus={false}
        className="mt-4 flex max-h-[min(calc(100dvh-2rem),40rem)] max-w-2xl flex-col overflow-hidden p-0 sm:mt-[12dvh] sm:max-h-[min(76dvh,40rem)] sm:p-0"
      >
        <Search key={opening} choose={choose} close={close} />
      </Dialog>
    </Palette>
  )
}

/** What is typed before the list has arrived is kept. */
const Search = ({ choose, close }: { readonly choose: (entry: Entry) => void; readonly close: () => void }) => {
  const [query, setQuery] = useState("")
  const [state, setState] = useState<{ readonly Finder: ComponentType<FinderProps> } | "loading" | "failed">("loading")
  const load = useCallback(() => {
    setState("loading")
    loadFinder().then(
      (Finder) => setState({ Finder }),
      () => setState("failed"),
    )
  }, [])
  useEffect(load, [load])
  if (typeof state === "object") return <state.Finder query={query} setQuery={setQuery} choose={choose} close={close} />
  return (
    <>
      <Field close={close}>
        {(ref) => (
          <input
            ref={ref}
            type="text"
            aria-label="Lesson, step or action"
            placeholder="Lesson, step or action"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={({ target }) => setQuery(target.value)}
            className={fieldClass}
          />
        )}
      </Field>
      {state === "failed" ? (
        <Row>
          <p role="alert">The search did not load. Check your connection.</p>
          <Button size="small" onClick={load}>
            Try again
          </Button>
        </Row>
      ) : (
        <Row busy>Loading</Row>
      )}
    </>
  )
}
