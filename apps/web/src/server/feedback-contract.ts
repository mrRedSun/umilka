/** Apart from the other contracts, so that a lesson loads it with the dialog and not before. */
import { Forbidden, NotFound, RateLimited } from "@workspace/app"
import { CourseId, StepId } from "@workspace/domain"
import { BrowserState, FeedbackText, StepScreen } from "@workspace/domain/feedback"
import { Schema } from "effect"
import { contract } from "./contracts.ts"

export const SendFeedback = contract({
  name: "SendFeedback",
  capability: "learn",
  input: Schema.Struct({
    courseId: CourseId,
    stepId: StepId,
    text: FeedbackText,
    screen: Schema.NullOr(StepScreen),
    browser: BrowserState,
  }),
  success: Schema.Null,
  errors: Schema.Union([NotFound, RateLimited, Forbidden]),
})
