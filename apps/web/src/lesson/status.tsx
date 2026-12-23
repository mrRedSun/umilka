/** A step's status in words. Shown for steps the learner has touched; "Not started" says nothing new. */
import type { StepStatus } from "@workspace/domain"

export const statusWords = (status: StepStatus): string | null => {
  switch (status._tag) {
    case "NotStarted":
      return null
    case "InProgress":
      return "In progress"
    case "Completed":
      return status.assisted ? "Done, with the solution" : "Done"
    case "Outdated":
      return "Done, then changed"
  }
}
