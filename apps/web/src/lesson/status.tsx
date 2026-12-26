/** A step's status, in words and as an icon. */
import type { StepStatus } from "@workspace/domain"
import type { Progress } from "../components/state.tsx"

/** Null for steps the learner has not touched: "Not started" says nothing new. */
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

export const progressOf = (status: StepStatus): Progress => {
  switch (status._tag) {
    case "NotStarted":
      return "open"
    case "InProgress":
      return "current"
    case "Completed":
    case "Outdated":
      return "done"
  }
}
