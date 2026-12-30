/**
 * F4 and Shift+F4 cycle an exercise's files and put the focus in the code.
 * Active only while the exercise has more than one file; docs/DESIGN.md, "Keys that meet".
 */
import { useEffect, useLayoutEffect, useRef } from "react"
import { isBehindDialog } from "../lib/page-start.ts"
import { useVisitor } from "../lib/visitor.ts"
import { type FileDirection, fileDirectionOf } from "./file-cycle.ts"

export const useFileKeys = (active: boolean, onStep: (direction: FileDirection) => void): void => {
  const { keyboard } = useVisitor()
  const step = useRef(onStep)
  useLayoutEffect(() => {
    step.current = onStep
  })
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = fileDirectionOf(event, keyboard)
      if (direction === null || event.isComposing || isBehindDialog()) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) step.current(direction)
    }
    // Before the editor, so Vim's modes and prompts never take the key first.
    document.addEventListener("keydown", onKeyDown, { capture: true })
    return () => document.removeEventListener("keydown", onKeyDown, { capture: true })
  }, [active, keyboard])
}
