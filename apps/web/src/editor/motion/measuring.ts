/**
 * CodeMirror's rounds of measuring. They have to see the editor as it is, so whatever is drawn
 * elsewhere steps aside for them, and what moves around the editor stands still. And when the round of a
 * frame is over, everything is where it belongs, just before the browser paints: the moment to look at
 * what changed.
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

/**
 * Stops the clock of what moves the part of the page the editor is in, such as the next question of a quiz.
 * WebKit works out where a moving box is each time it is asked. The width then differs in the last digits from
 * question to question, CodeMirror takes that for another width and measures again, until it gives up.
 * Returns what starts the clock again: nobody sees that it stood still.
 */
const holdAround = ({ dom }: EditorView): (() => void) => {
  const held = dom.ownerDocument.getAnimations().flatMap((animation) => {
    const { effect, playState, startTime } = animation
    // The picture of a page that fades into the next one is a part of the root element, and moves nothing in it.
    const isAround =
      effect instanceof KeyframeEffect && effect.pseudoElement === null && effect.target?.contains(dom) === true
    return isAround && playState === "running" && startTime !== null ? [{ animation, startTime }] : []
  })
  for (const { animation } of held) animation.startTime = null
  return () => {
    for (const { animation, startTime } of held) animation.startTime = startTime
  }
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
    const goOn = holdAround(view)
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
      goOn()
      drop()
    }
  }
  return () => {
    cancelAnimationFrame(frame)
    delete inner.measure
  }
}
