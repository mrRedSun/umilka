/** The server function of the feedback dialog, which is the only one that loads it. */
import { createServerFn } from "@tanstack/react-start"
import { Feedback } from "@workspace/app/feedback"
import { Effect } from "effect"
import { SendFeedback } from "./feedback-contract.ts"
import { decodeInput, serve } from "./rpc.server.ts"

export const sendFeedback = createServerFn({ method: "POST" })
  .validator(decodeInput(SendFeedback))
  .handler(serve(SendFeedback, (input, auth) => Feedback.use((f) => Effect.as(f.send(auth, input), null))))
