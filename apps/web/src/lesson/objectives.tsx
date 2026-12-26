/** What one can do after the lesson. It stands at its first step. */
import type { LessonPage } from "@workspace/app"
import { useId } from "react"
import { cn } from "../lib/cn.ts"

export const Objectives = ({
  of: { objectives },
  className,
}: {
  readonly of: Pick<LessonPage["lesson"], "objectives">
  readonly className?: string
}) => {
  const id = useId()
  if (objectives.length === 0) return null
  return (
    <section aria-labelledby={id} className={cn("objectives", className)}>
      <h2 id={id}>After this lesson you can</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5.5 text-muted-foreground">
        {objectives.map((objective) => (
          <li key={objective}>{objective}</li>
        ))}
      </ul>
    </section>
  )
}
