/** What the keys of the editor do: in the settings, from the palette of a lesson, and on `:help` in Vim. */
import type { ReactNode } from "react"
import { Keys } from "../components/keys.tsx"
import type { Shortcut } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"

const Row = ({
  typed,
  press,
  and,
  children,
}: {
  /** The same on every keyboard. */
  readonly typed?: string
  readonly press?: Shortcut
  /** The one that goes the other way. */
  readonly and?: Shortcut
  readonly children: ReactNode
}) => (
  <>
    <dt className="sm:whitespace-nowrap">
      {typed !== undefined && <kbd>{typed}</kbd>}
      {typed !== undefined && press !== undefined && ", "}
      {press !== undefined && <Keys of={press} />}
      {and !== undefined && (
        <>
          , <Keys of={and} />
        </>
      )}
    </dt>
    <dd className="text-muted-foreground">{children}</dd>
  </>
)

export const keysTitle = (vim: boolean): string => (vim ? "Keys in Vim mode" : "Keys in the editor")

export const EditorKeys = ({ vim }: { readonly vim: boolean }) => {
  const mac = useVisitor().keyboard === "mac"
  return (
    <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3 leading-snug">
      <Row press="run">Run{vim && ", in every mode"}</Row>
      <Row press="check">Check, in an exercise</Row>
      <Row press="next">Next step, or the next question of a quiz{vim && ", in every mode"}</Row>
      <Row press="back">The step before{vim && ", in every mode"}</Row>
      <Row press="nextFile" and="previousFile">
        Next and previous file, in an exercise with several{vim && ", in every mode"}
      </Row>
      <Row press="textDown" and="textUp">
        Scroll the text beside the code{vim && ", in every mode"}
        {mac && ". PageDown is fn ↓ on a laptop."}
      </Row>
      <Row press="outputDown" and="outputUp">
        Scroll the output{vim && ", in every mode"}
      </Row>
      <Row press="palette">Search lessons and actions{vim && !mac && ", in normal mode"}</Row>
      {vim ? (
        <>
          <Row typed="Esc Esc Tab">Leave the editor, from insert mode</Row>
          <Row typed=":w">Save now, in an exercise. Your code is also saved as you type.</Row>
          <Row typed="y, d">Copy to the clipboard too</Row>
          <Row typed={'"+p'} press="paste">
            Paste from the clipboard
          </Row>
          <Row typed="zo, zc">Open and close folded lines</Row>
          <Row press="deleteWord">
            Delete a word
            {!mac && (
              <>
                . <Keys of="closeTab" /> would close the tab.
              </>
            )}
          </Row>
          <Row typed=":noh" press="clearMarks">
            Clear the search marks
          </Row>
          <Row typed=":help">Show these keys while you write</Row>
        </>
      ) : (
        <>
          <Row typed="Esc Tab">Leave the editor</Row>
          <Row press="search">Search</Row>
          <Row typed="F8">Go to the next error in this file</Row>
          <Row press="suggest">
            Suggest a word
            {mac && ". If that changes the language of the keyboard, just type: words come up by themselves."}
          </Row>
        </>
      )}
    </dl>
  )
}
