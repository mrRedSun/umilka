/**
 * The widths at which the stylesheets put parts of a page in another order. The document has to have the same
 * order, because the Tab key and a screen reader go by it. The server does not know the width, and sends the
 * order of a wide window. CSS alone decides where everything is seen, so nothing moves when the order changes.
 */
import { useSyncExternalStore } from "react"

const width = (media: string, onServer: boolean) => {
  const isNow = (): boolean => window.matchMedia(media).matches
  /** Told of a change before the browser paints the new width. */
  const watch = (changed: () => void) => {
    const query = window.matchMedia(media)
    query.addEventListener("change", changed)
    return () => query.removeEventListener("change", changed)
  }
  return { isNow, watch, use: () => useSyncExternalStore(watch, isNow, () => onServer) }
}

/** Whether the work stands beside what there is to read (lesson.css), or both are one page. */
export const { isNow: areBeside, watch: watchBeside, use: useBeside } = width("(min-width: 68.75rem)", false)

/** Whether what Run and Check came to stands above the buttons (`.strip-words` in lesson.css). */
export const { use: useWordsAbove } = width("(max-width: 47.4375rem)", false)

/** Whether the header has a second line, for where the learner is (Tailwind's `max-sm`). */
export const { use: useTwoLines } = width("(width < 40rem)", false)
