/** What the motion draws, in the page's own colours, and how things arrive that only have to appear. */
import { EditorView } from "@codemirror/view"
import { tuning } from "./tuning.ts"

const { panel, matchMs, ease } = tuning
const arrives = { animation: `cm-motionArrive ${panel.arriveMs}ms ${ease}` }
const focusedCursor = ".cm-content:focus ~ .cm-vimCursorLayer > .cm-fat-cursor"

export const motionTheme = EditorView.theme({
  "@keyframes cm-motionArrive": { from: { opacity: "0", translate: `0 ${panel.px}px` } },
  "@keyframes cm-motionAppear": { from: { opacity: "0" } },
  "@keyframes cm-motionMatch": { from: { backgroundColor: "transparent", outlineColor: "transparent" } },

  // The engine leaves its layer among the columns, where it would take its cursors along when it slides.
  ".cm-vimCursorLayer": { position: "absolute", left: "0", top: "0", contain: "size style" },
  ".cm-motionCursors": { zIndex: "151", pointerEvents: "none" },
  ".cm-motionCursor": {
    visibility: "hidden",
    backgroundColor: "var(--foreground)",
    color: "var(--code)",
    contain: "strict",
    whiteSpace: "pre",
  },
  ".cm-motionCursor > span": { position: "absolute" },
  ".cm-motionRing": { outline: "2px solid var(--primary)", borderRadius: "1px", opacity: "0" },
  ".cm-motionFlashes": { zIndex: "-1", pointerEvents: "none" },
  ".cm-motionFlash": { backgroundColor: "color-mix(in srgb, var(--primary) 26%, transparent)", opacity: "0" },

  ".cm-searchMatch": { animation: `cm-motionMatch ${matchMs}ms ease-out` },
  ".cm-tooltip-autocomplete": arrives,
  ".cm-vimPrompting .cm-vimPrompt": arrives,
  ".cm-vimMessage": arrives,
  ".cm-vimStatus": { position: "relative" },
  ".cm-motionGone": { position: "absolute", overflow: "hidden", color: "var(--muted-foreground)", whiteSpace: "pre" },
  ".cm-motionGone span": { display: "none" },
  ".cm-motionGone input": {
    padding: "0",
    border: "none",
    background: "transparent",
    color: "inherit",
    font: "inherit",
  },
  ".cm-motionPopup": {
    pointerEvents: "none",
    "& > ul": {
      margin: "0",
      padding: "0",
      minWidth: "250px",
      maxHeight: "10em",
      overflow: "hidden",
      fontFamily: "monospace",
      whiteSpace: "nowrap",
      listStyle: "none",
    },
    "& > ul > li": { padding: "1px 3px", lineHeight: "1.2" },
    "& > ul > li[aria-selected]": { backgroundColor: "var(--primary)", color: "var(--primary-foreground)" },
  },

  "@media (prefers-reduced-motion: reduce)": {
    ".cm-tooltip-autocomplete, .cm-vimPrompting .cm-vimPrompt, .cm-vimMessage": {
      animationName: "cm-motionAppear",
    },
  },
  // There the browser paints every background in the page's own colour, and a block would be nothing.
  // Within a media query a theme has no `&`, so the focus is asked of the text, a sibling.
  "@media (forced-colors: active)": {
    [`${focusedCursor}, .cm-scroller .cm-motionCursor`]: {
      forcedColorAdjust: "none",
      background: "CanvasText",
      color: "Canvas !important",
    },
    [`${focusedCursor}[style*="color: transparent"], ${focusedCursor}:is(.cm-onFold *)`]: {
      background: "transparent",
      boxShadow: "inset 0 -3px 0 CanvasText",
      color: "transparent !important",
    },
    ".cm-motionFlash": { forcedColorAdjust: "none", backgroundColor: "Highlight" },
  },
})
