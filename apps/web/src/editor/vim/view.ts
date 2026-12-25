import type { EditorView } from "@codemirror/view"

/** The editor behind the engine's adapter, which has two types in the library: one says `any` here. */
export const viewOf = (cm: { readonly cm6: unknown }): EditorView =>
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the adapter is made with an EditorView and keeps it under this name
  cm.cm6 as EditorView
