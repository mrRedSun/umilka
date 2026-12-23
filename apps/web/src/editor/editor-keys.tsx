/** What the keys of the editor do: in the settings, and on `:help` in Vim. */
import type { ReactNode } from "react"

const Row = ({ keys, children }: { readonly keys: string; readonly children: ReactNode }) => (
  <>
    <dt>
      <kbd className="whitespace-nowrap font-mono">{keys}</kbd>
    </dt>
    <dd className="text-muted-foreground">{children}</dd>
  </>
)

export const EditorKeys = ({ vim }: { readonly vim: boolean }) => (
  <>
    <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 text-sm">
      <Row keys="Ctrl+Enter">Run{vim && ", in every mode"}</Row>
      <Row keys="Ctrl+Shift+Enter">Check, in an exercise</Row>
      {vim ? (
        <>
          <Row keys="Esc Esc Tab">Leave the editor, from insert mode</Row>
          <Row keys=":w">Save now, in an exercise. Your code is also saved as you type.</Row>
          <Row keys="y, d">Copy to the clipboard too</Row>
          <Row keys={'"+p, Ctrl+Shift+V'}>Paste from the clipboard</Row>
          <Row keys="zo, zc">Open and close folded lines</Row>
          <Row keys="Ctrl+Backspace">Delete a word. Ctrl+W would close the tab.</Row>
          <Row keys=":noh, Ctrl+L">Clear the search marks</Row>
          <Row keys=":help">Show these keys while you write</Row>
        </>
      ) : (
        <>
          <Row keys="Esc Tab">Leave the editor</Row>
          <Row keys="Ctrl+F">Search</Row>
          <Row keys="Ctrl+Space">Suggest a word</Row>
        </>
      )}
    </dl>
    <p className="mt-4 text-muted-foreground text-sm">On a Mac, Cmd works in place of Ctrl for Run and Check.</p>
  </>
)
