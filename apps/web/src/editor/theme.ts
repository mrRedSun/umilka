/** The editor: a dark indigo surface in both themes. The colours are CSS variables, from tokens.css. */
import { codeFolding, HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import type { Extension } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { hiddenLinesLabel, licenceLabel, licenceRange } from "./hidden-lines.ts"

/** A row of the completion popup, also for the copy of it that fades out (motion/panels.ts). */
const popupList = {
  maxHeight: "15rem",
  minWidth: "14rem",
  padding: "0.25rem",
  fontFamily: "var(--font-mono)",
  fontSize: "0.9375rem",
}
const popupRow = { padding: "0.125rem 0.625rem", lineHeight: "1.5rem", borderRadius: "5px" }
const popupChoice = { backgroundColor: "var(--code-cursor)", color: "var(--code)", fontWeight: "600" }

const view = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--code)", color: "var(--code-foreground)", fontSize: "0.9375rem" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: "var(--font-mono)",
      fontWeight: "450",
      lineHeight: "1.625rem",
      overflow: "auto",
      scrollbarWidth: "thin",
      scrollbarColor: "var(--code-input) transparent",
    },
    ".cm-content": { padding: "0.75rem 0", caretColor: "var(--code-cursor)" },
    ".cm-line": { padding: "0 1rem 0 0.5rem" },
    ".cm-gutters": { backgroundColor: "var(--code)", color: "var(--code-muted)", border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "2.5rem", padding: "0 0.5rem 0 0.75rem" },
    ".cm-gutter-lint": { width: "0.75rem" },
    ".cm-gutter-lint .cm-gutterElement": { padding: "0" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
    // Seen through, because the selection is drawn behind it.
    "&.cm-focused .cm-activeLine, &.cm-focused .cm-activeLineGutter": {
      backgroundColor: "color-mix(in srgb, var(--code-raised) 55%, transparent)",
    },
    "&.cm-focused .cm-lineNumbers .cm-activeLineGutter": { color: "var(--code-foreground)", fontWeight: "700" },
    ".cm-cursor": { borderLeftColor: "var(--code-cursor)", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "var(--code-selection)",
    },
    // What the text beside the code speaks of. It is behind the letters, which keep their contrast on it.
    ".cm-lens": {
      border: "2px solid var(--code-cursor)",
      borderRadius: "5px",
      backgroundColor: "var(--code-lens)",
      animation: "appear 160ms linear",
      transition: ["left", "top", "width", "height"].map((side) => `${side} 240ms var(--ease-out)`).join(","),
    },
    "@media (prefers-reduced-motion: reduce)": { ".cm-lens": { transition: "none" } },
    ".cm-selectionMatch": { backgroundColor: "var(--code-raised)" },
    "&.cm-focused .cm-matchingBracket": {
      backgroundColor: "var(--code-selection)",
      outline: "1px solid var(--code-input)",
    },
    "&.cm-focused .cm-nonmatchingBracket": {
      backgroundColor: "transparent",
      outline: "1px solid var(--code-error)",
    },
    ".cm-foldPlaceholder": {
      backgroundColor: "transparent",
      border: "none",
      color: "var(--code-muted)",
      font: "inherit",
      padding: "0",
      margin: "0",
      textDecoration: "underline",
      textDecorationColor: "var(--code-input)",
      textUnderlineOffset: "0.2em",
    },
    ".cm-foldPlaceholder:hover": { color: "var(--code-foreground)", textDecorationColor: "currentColor" },
    ".cm-tooltip": {
      backgroundColor: "var(--code-raised)",
      color: "var(--code-foreground)",
      border: "1.5px solid var(--code-input)",
      borderRadius: "8px",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul, .cm-motionPopup > ul": popupList,
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li, .cm-motionPopup > ul > li": popupRow,
    ".cm-tooltip-autocomplete ul li[aria-selected], .cm-motionPopup > ul > li[aria-selected]": popupChoice,
    ".cm-completionMatchedText": { textDecoration: "none", color: "var(--code-cursor)", fontWeight: "600" },
    ".cm-completionDetail": { color: "var(--code-muted)", fontStyle: "normal" },
    "li[aria-selected] > .cm-completionMatchedText, li[aria-selected] > .cm-completionLabel > .cm-completionMatchedText, li[aria-selected] > .cm-completionDetail":
      { color: "inherit" },
    // It is the same one for every word.
    ".cm-completionIcon": { display: "none" },
    ".cm-diagnostic": {
      fontFamily: "var(--font-sans)",
      fontSize: "1rem",
      padding: "0.5rem 0.875rem",
      borderLeftWidth: "4px",
    },
    ".cm-tooltip-lint": { overflow: "hidden" },
    ".cm-diagnostic-error": { borderLeftColor: "var(--code-error)" },
    ".cm-diagnostic-warning": { borderLeftColor: "var(--code-cursor)" },
    // Lines instead of the library's image underline, so they get our colours.
    ".cm-lintRange-error": {
      backgroundImage: "none",
      textDecoration: "underline wavy var(--code-error)",
      textUnderlineOffset: "0.25em",
    },
    ".cm-lintRange-warning": {
      backgroundImage: "none",
      textDecoration: "underline wavy var(--code-cursor)",
      textUnderlineOffset: "0.25em",
    },
    ".cm-lint-marker": {
      width: "0.5rem",
      height: "0.5rem",
      margin: "0.5625rem 0.125rem",
      borderRadius: "50%",
      content: '""',
    },
    ".cm-lint-marker-error": { backgroundColor: "var(--code-error)" },
    ".cm-lint-marker-warning": { backgroundColor: "var(--code-cursor)" },
    ".cm-panels": {
      // Above the code, but below the bars of the lesson. The library says 300.
      zIndex: "1",
      backgroundColor: "var(--code-raised)",
      color: "var(--code-foreground)",
      borderColor: "var(--code-border)",
    },
    ".cm-panel.cm-search": { padding: "0.625rem 2.5rem 0.625rem 1rem", fontSize: "1rem", lineHeight: "1.5" },
    ".cm-panel.cm-search label": { fontSize: "1rem", marginRight: "0.75rem" },
    ".cm-panel.cm-search input[type=checkbox]": { accentColor: "var(--code-cursor)" },
    ".cm-panel.cm-search [name=close]": {
      top: "0.5rem",
      right: "0.75rem",
      width: "2rem",
      height: "2rem",
      borderRadius: "7px",
      color: "inherit",
      fontSize: "1.375rem",
      cursor: "pointer",
    },
    ".cm-panel.cm-search [name=close]:hover": { backgroundColor: "var(--code-selection)" },
    ".cm-textfield": {
      backgroundColor: "var(--code)",
      color: "inherit",
      fontFamily: "var(--font-mono)",
      fontSize: "0.9375rem",
      padding: "0.25rem 0.625rem",
      border: "1.5px solid var(--code-input)",
      borderRadius: "7px",
    },
    ".cm-textfield::placeholder": { color: "var(--code-muted)", opacity: "1" },
    ".cm-button": {
      background: "transparent",
      color: "inherit",
      fontSize: "1rem",
      fontWeight: "650",
      padding: "0.125rem 0.875rem",
      border: "1.5px solid var(--code-input)",
      borderRadius: "99px",
      cursor: "pointer",
    },
    ".cm-button:hover": { borderColor: "var(--code-foreground)" },
    ".cm-button:active": { backgroundImage: "none", backgroundColor: "var(--code-selection)" },
    // Not gold inside: the cursor stands on what was found.
    ".cm-searchMatch": { backgroundColor: "var(--code-selection)", outline: "1px solid var(--code-cursor)" },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "var(--code-selection)",
      outline: "2px solid var(--code-cursor)",
    },
  },
  { dark: true },
)

/** Words of the language, types, text, numbers and macros each have a colour. Comments step back. */
const colours = HighlightStyle.define([
  { tag: [tags.comment, tags.meta], color: "var(--syntax-comment)" },
  {
    tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword],
    color: "var(--syntax-keyword)",
    fontWeight: "600",
  },
  { tag: [tags.string, tags.character, tags.escape], color: "var(--syntax-string)" },
  { tag: [tags.number, tags.bool], color: "var(--syntax-number)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--syntax-type)" },
  {
    tag: [tags.function(tags.variableName), tags.definition(tags.variableName)],
    color: "var(--syntax-function)",
    fontWeight: "600",
  },
  { tag: tags.macroName, color: "var(--syntax-macro)" },
])

/** A fold reads as what it is, and is a button for keyboards and screen readers. */
export const foldedLines: Extension = codeFolding({
  preparePlaceholder: (state, { from, to }) => {
    const first = state.doc.lineAt(from).number
    const last = state.doc.lineAt(to).number
    const licence = licenceRange(state.doc.toString())
    const isLicence = licence !== null && first === licence[0] && last === licence[1]
    return { count: last - first + 1, isLicence }
  },
  placeholderDOM: (_view, onclick, { count, isLicence }: { readonly count: number; readonly isLicence: boolean }) => {
    const label = isLicence ? licenceLabel(count) : hiddenLinesLabel(count)
    const button = document.createElement("button")
    button.type = "button"
    button.className = "cm-foldPlaceholder"
    button.textContent = label
    button.setAttribute("aria-label", `${label}. Show them`)
    button.onclick = onclick
    return button
  },
})

export const editorTheme: Extension = [view, syntaxHighlighting(colours)]
