/** What every editor's toolbar ends with: the Vim switch, and what the keys do. */
import { useHydrated } from "@tanstack/react-router"
import { type ReactNode, useEffect, useId } from "react"
import { Button } from "../components/ui/button.tsx"
import { cn } from "../lib/cn.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { useVimMode } from "./vim-mode.tsx"

const VimSwitch = () => {
  const { wanted, vim, failed, unsaved, toggle, retry, claimVoice, voice } = useVimMode()
  const live = useHydrated()
  const id = useId()
  useEffect(() => claimVoice(id), [claimVoice, id])
  const speaks = voice === id
  return (
    <>
      {speaks && (
        <span role="status" className="text-right text-muted-foreground empty:hidden">
          {failed ? "Vim did not load, so these are the standard keys." : unsaved ? "Vim setting not saved." : ""}
        </span>
      )}
      {speaks && failed && (
        <Button variant="quiet" size="inline" onClick={retry}>
          Try again
        </Button>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={wanted}
        aria-disabled={!live || undefined}
        aria-busy={(wanted && vim === null && !failed) || undefined}
        onMouseDown={keepsEditorFocus}
        onClick={live ? toggle : undefined}
        className="group flex h-8 shrink-0 items-center gap-2"
      >
        Vim
        <span className="flex h-4 w-7 items-center rounded-full border border-border-strong bg-background p-0.5 transition-colors group-aria-checked:border-primary group-aria-checked:bg-primary">
          <span className="size-2.5 rounded-full bg-border-strong transition-transform group-aria-checked:translate-x-3 group-aria-checked:bg-primary-foreground" />
        </span>
      </button>
    </>
  )
}

const Keys = ({ children }: { readonly children: string }) => (
  <kbd className="whitespace-nowrap font-mono text-sm">{children}</kbd>
)

const Row = ({ keys, children }: { readonly keys: ReactNode; readonly children: ReactNode }) => (
  <>
    <dt>{keys}</dt>
    <dd className="text-muted-foreground">{children}</dd>
  </>
)

const EditorHelp = ({ checks }: { readonly checks: boolean }) => {
  const id = useId()
  const { wanted } = useVimMode()
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        className="h-8 shrink-0 text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground"
      >
        Keys
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-labelledby={`${id}-title`}
        className="editor-help max-h-[80dvh] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border-strong bg-background p-5 text-base text-foreground"
      >
        <h2 id={`${id}-title`} className="font-semibold">
          {wanted ? "Keys in Vim mode" : "Keys in the editor"}
        </h2>
        <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 text-sm">
          <Row keys={<Keys>Ctrl+Enter</Keys>}>Run{wanted && ", in every mode"}</Row>
          {checks && <Row keys={<Keys>Ctrl+Shift+Enter</Keys>}>Check</Row>}
          {wanted ? (
            <>
              <Row keys={<Keys>Esc Esc Tab</Keys>}>Leave the editor, from insert mode</Row>
              {checks && <Row keys={<Keys>:w</Keys>}>Save now. Your code is also saved as you type.</Row>}
              <Row keys={<Keys>y, d</Keys>}>Copy to the clipboard too</Row>
              <Row keys={<Keys>"+p, Ctrl+Shift+V</Keys>}>Paste from the clipboard</Row>
              <Row keys={<Keys>zo, zc</Keys>}>Open and close folded lines</Row>
              <Row keys={<Keys>Ctrl+Backspace</Keys>}>Delete a word. Ctrl+W would close the tab.</Row>
              <Row keys={<Keys>:noh, Ctrl+L</Keys>}>Clear the search marks</Row>
            </>
          ) : (
            <>
              <Row keys={<Keys>Esc Tab</Keys>}>Leave the editor</Row>
              <Row keys={<Keys>Ctrl+F</Keys>}>Search</Row>
              <Row keys={<Keys>Ctrl+Space</Keys>}>Suggest a word</Row>
            </>
          )}
        </dl>
        <p className="mt-4 text-muted-foreground text-sm">On a Mac, Cmd works in place of Ctrl for Run and Check.</p>
      </div>
    </>
  )
}

export const EditorTools = ({ checks, className }: { readonly checks: boolean; readonly className?: string }) => (
  <div className={cn("flex items-center gap-4 text-sm", className)}>
    <VimSwitch />
    <EditorHelp checks={checks} />
  </div>
)
