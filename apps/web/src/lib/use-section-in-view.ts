/**
 * Which section of a page the reader is at: the last one that reaches into the upper third of the window,
 * or the one just chosen, because a short one at the end never gets that far up.
 */
import { useCallback, useEffect, useState } from "react"

/** `anchors` are the ids of the sections, from top to bottom. */
export const useSectionInView = (anchors: ReadonlyArray<string>) => {
  const [inView, setInView] = useState(anchors[0] ?? null)
  const [chosen, setChosen] = useState<string | null>(null)
  const key = anchors.join(" ")

  useEffect(() => {
    const names = key.split(" ")
    const above = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) above.add(target.id)
          else above.delete(target.id)
        }
        const last = names.findLast((name) => above.has(name))
        if (last !== undefined) setInView(last)
      },
      { rootMargin: "0px 0px -65% 0px" },
    )
    for (const name of names) {
      const section = document.getElementById(name)
      if (section !== null) observer.observe(section)
    }
    return () => observer.disconnect()
  }, [key])

  useEffect(() => {
    if (chosen === null) return
    const leave = () => setChosen(null)
    const signs = ["wheel", "touchmove", "keydown"] as const
    for (const sign of signs) window.addEventListener(sign, leave, { passive: true })
    return () => {
      for (const sign of signs) window.removeEventListener(sign, leave)
    }
  }, [chosen])

  return { inView: chosen ?? inView, choose: useCallback((anchor: string) => setChosen(anchor), []) }
}
