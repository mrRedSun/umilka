/** Which module the reader is at: the last one that reaches into the upper third of the window. */
import type { ModuleOverview } from "@workspace/app"
import { useEffect, useState } from "react"
import { moduleAnchor } from "./words.ts"

export const useModuleInView = (modules: ReadonlyArray<ModuleOverview>): string | null => {
  const [inView, setInView] = useState(modules[0]?.id ?? null)
  useEffect(() => {
    const above = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) above.add(target.id)
          else above.delete(target.id)
        }
        const last = modules.findLast(({ id }) => above.has(moduleAnchor(id)))
        if (last !== undefined) setInView(last.id)
      },
      { rootMargin: "0px 0px -65% 0px" },
    )
    for (const { id } of modules) {
      const section = document.getElementById(moduleAnchor(id))
      if (section !== null) observer.observe(section)
    }
    return () => observer.disconnect()
  }, [modules])
  return inView
}
