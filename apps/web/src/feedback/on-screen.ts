/**
 * What the learner has on the screen in a step, for feedback on it. Each part of a step says it for itself, and is
 * asked when the dialog opens. What is sent of it is decided in step-screen.ts, which comes with the dialog.
 */
import type { BlockName, FilePath, OptionId, QuestionId } from "@workspace/domain"
import { useEffect, useLayoutEffect, useRef } from "react"
import type { Activity } from "../lesson/use-execution.ts"

type Files = Readonly<Record<string, string>>

interface Code {
  readonly files: Files
  readonly open: FilePath
  readonly activity: Activity
  /** What the last Run or Check began with. Null before the first. */
  readonly ran: Files | null
}

export type Part =
  | (Code & { readonly _tag: "exercise" })
  | (Code & {
      readonly _tag: "example"
      readonly number: number
      readonly name: typeof BlockName.Type | null
      readonly inView: boolean
      readonly changed: boolean
    })
  | {
      readonly _tag: "question"
      readonly question: QuestionId
      readonly number: number
      readonly chosen: ReadonlyArray<OptionId>
      readonly verdict: "right" | "wrong" | null
    }

const shown = new Set<{ readonly current: () => Part }>()

/** For as long as the component is on the page. */
export const useOnScreen = (part: () => Part): void => {
  const latest = useRef(part)
  useLayoutEffect(() => {
    latest.current = part
  })
  useEffect(() => {
    shown.add(latest)
    return () => void shown.delete(latest)
  }, [])
}

export const onScreen = (): ReadonlyArray<Part> => [...shown].map(({ current }) => current())
