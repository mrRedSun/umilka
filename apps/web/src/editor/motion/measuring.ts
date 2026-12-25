/**
 * CodeMirror's rounds of measuring. They have to see the editor as it is, so whatever is drawn
 * elsewhere steps aside for them. And when the round of a frame is over, everything is where it
 * belongs, just before the browser paints: the moment to look at what changed.
 */
import type { EditorView } from "@codemirror/view"

/** CodeMirror has this method and does not list it in its types. */
interface Measuring {
  measure?: (flush?: boolean) => void
}

export interface Around {
  readonly lift: () => void
  readonly look: () => void
  readonly drop: () => void
}

/** Returns what ends it. */
export const aroundMeasuring = (view: EditorView, { lift, look, drop }: Around): (() => void) => {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: `measure` is not in the public type, and is looked for below
  const inner = view as unknown as Measuring
  const { measure } = inner
  // Without it a slide would be taken for the truth. Then rather no motion at all.
  if (measure === undefined) throw new Error("this CodeMirror measures in another way")
  let frame = 0
  inner.measure = (flush = true) => {
    lift()
    try {
      measure.call(view, flush)
      if (flush) look()
      // In the middle of a command, which may move on. It took the place of the round of this frame.
      else if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0
          inner.measure?.()
        })
      }
    } finally {
      drop()
    }
  }
  return () => {
    cancelAnimationFrame(frame)
    delete inner.measure
  }
}
