/** How Vim mode looks: the cursor of each mode, the line below the code, and nothing that blinks. */
import { Prec } from "@codemirror/state"
import { EditorView } from "@codemirror/view"

const underline = {
  background: "transparent",
  boxShadow: "inset 0 -3px 0 var(--foreground)",
}

// The highest there is, because the library's own colours claim the same.
export const vimTheme = Prec.highest(
  EditorView.theme({
    ".cm-cursorLayer": { animation: "none !important" },
    // The block takes the text's colour and the character on it the page's.
    "&.cm-focused .cm-fat-cursor": { background: "var(--foreground)", color: "var(--code) !important" },
    // Shorter than a line: a command is pending, or Replace mode.
    '&.cm-focused .cm-fat-cursor[style*="color: transparent"]': { ...underline, color: "transparent !important" },
    "&.cm-focused.cm-onFold .cm-fat-cursor": { ...underline, color: "transparent !important" },
    "&:not(.cm-focused) .cm-fat-cursor": {
      background: "none",
      outline: "1px solid var(--muted-foreground)",
      outlineOffset: "-1px",
    },
    ".cm-lineNumbers .cm-activeLineGutter": { color: "var(--foreground)" },

    ".cm-panels-bottom": { borderTop: "1px solid var(--border)" },
    ".cm-vimStatus": {
      display: "flex",
      alignItems: "flex-start",
      gap: "1rem",
      minHeight: "2rem",
      padding: "0.25rem 1rem",
      fontFamily: "var(--font-mono)",
      fontSize: "0.875rem",
      lineHeight: "1.5rem",
    },
    ".cm-vimSaid": { display: "flex", flex: "1", minWidth: "0", gap: "0 1rem", flexWrap: "wrap" },
    ".cm-vimMode-name": { whiteSpace: "nowrap", fontWeight: "600" },
    '.cm-vimMode-name[data-mode="NORMAL"]': { fontWeight: "400" },
    ".cm-vimRecording": { whiteSpace: "nowrap" },
    ".cm-vimRecording:empty, .cm-vimMessage:empty": { display: "none" },
    ".cm-vimMessage": { color: "var(--muted-foreground)", overflowWrap: "anywhere" },
    ".cm-vimMessage-long": { flexBasis: "100%", maxHeight: "9rem", overflow: "auto", whiteSpace: "pre" },
    ".cm-vimPending": { flexShrink: "0", minWidth: "3rem", textAlign: "right" },

    // The library writes its own mode line where the prompt goes. Ours has its place.
    ".cm-vimPrompt": { display: "none", flex: "1", minWidth: "0" },
    ".cm-vimPrompting .cm-vimPrompt": { display: "block" },
    ".cm-vimPrompting .cm-vimSaid": { display: "none" },
    ".cm-vimPrompt span, .cm-vimPrompt input": { fontFamily: "inherit !important" },
    ".cm-vimPrompt input": {
      minWidth: "0",
      padding: "0",
      border: "none",
      outline: "none",
      background: "transparent",
      color: "inherit",
      font: "inherit",
    },
    // "(Vim regexp: set nopcre)", a switch nobody asked for.
    ".cm-vimPrompt > span, .cm-vimPrompt div > span + span": { display: "none" },
  }),
)
