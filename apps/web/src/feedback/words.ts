/** What the feedback dialog says: what goes along, what is wrong with the text, and why it was not sent. */
import type { Forbidden, NotFound, RateLimited, Unauthenticated } from "@workspace/app"
import type { StepKindTag } from "@workspace/domain"
import { feedbackLimits } from "@workspace/domain/feedback"
import { generalWords } from "../account/words.ts"
import { callFailedWords } from "../lib/call-failed.ts"
import type { CallFailed, InputRefused } from "../server/call.ts"
import type { Part } from "./on-screen.ts"

/** One line, and nothing in it that is not so: a step without code sends none. */
export const goesAlong = (kind: StepKindTag, parts: ReadonlyArray<Part>): string => {
  switch (kind) {
    case "exercise":
      return "Sent with it: your name, code, last result and browser."
    case "quiz":
      return "Sent with it: your name, answer and browser."
    case "explainer":
      return parts.some(({ _tag }) => _tag === "example")
        ? goesAlong("exercise", parts)
        : "Sent with it: your name and browser."
  }
}

export const textProblem = (text: string): string | null => {
  const { length } = text.trim()
  if (length === 0) return "Write what is wrong first."
  return length > feedbackLimits.text
    ? `This is too long. At most ${feedbackLimits.text.toLocaleString("en")} characters can be sent.`
    : null
}

type Refusal = NotFound | RateLimited | Forbidden | Unauthenticated | CallFailed | InputRefused

export const notSentWords = (error: Refusal): string => {
  switch (error._tag) {
    case "NotFound":
      return "This step has changed since you opened it. Copy your text, then reload the page."
    case "Unauthenticated":
      return "You are signed out. Sign in again in another tab, then send it."
    case "CallFailed":
      // Twice is better than not at all.
      return error.late ? "The server did not answer in time. Send it again." : callFailedWords(error)
    case "RateLimited":
    case "Forbidden":
    case "InputRefused":
      return generalWords(error)
  }
}
