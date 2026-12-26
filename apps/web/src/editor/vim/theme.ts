/** How Vim mode looks: the cursor of each mode, the line below the code, and nothing that blinks. */
import { Prec } from "@codemirror/state"
import { EditorView } from "@codemirror/view"

/** The editor without the app around it, as in the tests, has only the page's own colour. */
const cursor = "var(--code-cursor, var(--foreground))"

const underline = {
  background: "transparent",
  boxShadow: `inset 0 -3px 0 ${cursor}`,
}

// The highest there is, because the library's own colours claim the same.
export const vimTheme = Prec.highest(
  EditorView.theme({
    ".cm-cursorLayer": { animation: "none !important" },
    // Gold, and the character on it in the colour of the surface.
    "&.cm-focused .cm-fat-cursor": { background: cursor, color: "var(--code) !important" },
    // Shorter than a line: a command is pending, or Replace mode.
    '&.cm-focused .cm-fat-cursor[style*="color: transparent"]': { ...underline, color: "transparent !important" },
    "&.cm-focused.cm-onFold .cm-fat-cursor": { ...underline, color: "transparent !important" },
    "&:not(.cm-focused) .cm-fat-cursor": {
      background: "none",
      outline: "1px solid var(--code-muted)",
      outlineOffset: "-1px",
    },
    ".cm-lineNumbers .cm-activeLineGutter": { color: "var(--code-foreground)" },

    ".cm-panels.cm-panels-bottom": {
      backgroundColor: "var(--code)",
      borderTop: "1px solid var(--code-border)",
    },
    ".cm-vimStatus": {
      display: "flex",
      alignItems: "flex-start",
      gap: "1rem",
      minHeight: "2.375rem",
      padding: "0.375rem 1.5rem",
      fontFamily: "var(--font-mono)",
      fontSize: "0.9375rem",
      lineHeight: "1.625rem",
    },
    ".cm-vimSaid": { display: "flex", flex: "1", minWidth: "0", gap: "0 1rem", flexWrap: "wrap" },
    ".cm-vimMode-name": { whiteSpace: "nowrap", fontWeight: "700", color: "var(--code-cursor)" },
    '.cm-vimMode-name[data-mode="NORMAL"]': { fontWeight: "var(--code-label-weight)", color: "var(--code-label)" },
    ".cm-vimRecording": { whiteSpace: "nowrap" },
    ".cm-vimRecording:empty, .cm-vimMessage:empty": { display: "none" },
    ".cm-vimMessage": { color: "var(--code-foreground)", overflowWrap: "anywhere" },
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
