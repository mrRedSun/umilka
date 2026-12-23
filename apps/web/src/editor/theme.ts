/** The editor in the page's own colours and type. The values are CSS variables, so themes switch by themselves. */
import { codeFolding, HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import type { Extension } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { hiddenLinesLabel } from "./hidden-lines.ts"

const view = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--code)", color: "var(--foreground)", fontSize: "0.875rem" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5rem", overflow: "auto" },
  ".cm-content": { padding: "0.75rem 0", caretColor: "var(--foreground)" },
  ".cm-line": { padding: "0 1rem 0 0.5rem" },
  ".cm-gutters": { backgroundColor: "var(--code)", color: "var(--muted-foreground)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "2.5rem", padding: "0 0.5rem 0 0.75rem" },
  ".cm-gutter-lint": { width: "0.75rem" },
  ".cm-gutter-lint .cm-gutterElement": { padding: "0" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  // Seen through, because the selection is drawn behind it.
  "&.cm-focused .cm-activeLine, &.cm-focused .cm-activeLineGutter": {
    backgroundColor: "color-mix(in srgb, var(--foreground) 5%, transparent)",
  },
  ".cm-cursor": { borderLeftColor: "var(--foreground)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--code-selection)",
  },
  ".cm-selectionMatch": { backgroundColor: "var(--code-active)" },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--code-selection)",
    outline: "1px solid var(--border-strong)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "transparent",
    border: "none",
    color: "var(--muted-foreground)",
    font: "inherit",
    padding: "0",
    margin: "0",
    textDecoration: "underline",
    textUnderlineOffset: "0.2em",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    border: "1px solid var(--border-strong)",
    borderRadius: "4px",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--primary)",
    color: "var(--primary-foreground)",
  },
  ".cm-diagnostic": { fontFamily: "var(--font-sans)", padding: "0.5rem 0.75rem", borderLeftWidth: "3px" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--destructive)" },
  ".cm-diagnostic-warning": { borderLeftColor: "var(--muted-foreground)" },
  // Lines instead of the library's image underline, so both themes get their own colour.
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--destructive)",
    textUnderlineOffset: "0.25em",
  },
  ".cm-lintRange-warning": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--muted-foreground)",
    textUnderlineOffset: "0.25em",
  },
  ".cm-lint-marker": {
    width: "0.5rem",
    height: "0.5rem",
    margin: "0.5rem 0.125rem",
    borderRadius: "50%",
    content: '""',
  },
  ".cm-lint-marker-error": { backgroundColor: "var(--destructive)" },
  ".cm-lint-marker-warning": { backgroundColor: "var(--muted-foreground)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--foreground)", borderColor: "var(--border)" },
  ".cm-textfield": {
    backgroundColor: "var(--background)",
    border: "1px solid var(--border-strong)",
    borderRadius: "4px",
  },
  ".cm-button": { background: "var(--background)", border: "1px solid var(--border-strong)", borderRadius: "4px" },
  ".cm-searchMatch": { backgroundColor: "var(--code-selection)", outline: "1px solid var(--border-strong)" },
})

/** Four colours carry it: words of the language, names, literals, and comments that step back. */
const colours = HighlightStyle.define([
  { tag: [tags.comment, tags.meta], color: "var(--syntax-comment)" },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword], color: "var(--syntax-keyword)" },
  { tag: [tags.string, tags.character, tags.number, tags.bool, tags.escape], color: "var(--syntax-literal)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--syntax-type)" },
  { tag: [tags.function(tags.variableName), tags.macroName, tags.definition(tags.variableName)], fontWeight: "600" },
])

/** A fold reads as what it is, and is a button for keyboards and screen readers. */
export const foldedLines: Extension = codeFolding({
  preparePlaceholder: (state, { from, to }) => state.doc.lineAt(to).number - state.doc.lineAt(from).number + 1,
  placeholderDOM: (_view, onclick, count: number) => {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "cm-foldPlaceholder"
    button.textContent = hiddenLinesLabel(count)
    button.setAttribute("aria-label", `${hiddenLinesLabel(count)}. Show them`)
    button.onclick = onclick
    return button
  },
})

export const editorTheme: Extension = [view, syntaxHighlighting(colours)]
