/** Whether the work stands beside what there is to read (lesson.css), or both are one page. */
import { useSyncExternalStore } from "react"

const wide = "(min-width: 68.75rem)"
export const areBeside = (): boolean => window.matchMedia(wide).matches
export const useBeside = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      const width = window.matchMedia(wide)
      width.addEventListener("change", changed)
      return () => width.removeEventListener("change", changed)
    },
    areBeside,
    () => false,
  )
