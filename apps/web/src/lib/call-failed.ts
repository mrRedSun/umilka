/** What to do when a call got no answer we understand, or was never made. */
import type { CallFailed } from "../server/call.ts"

export const callFailedWords = ({ status, late }: CallFailed): string => {
  // It may have been done all the same, so doing it again is not the first thing to try.
  if (late) return "The server did not answer in time. Reload the page to see whether it worked, then try again."
  return status === null
    ? "The server cannot be reached. Check your connection and try again."
    : "Something went wrong on the server. Try again."
}

export const stepChangedWords = "This step has changed. Reload the page."

export const inputRefusedWords =
  "This was not sent: it is too long, or not what this page expects. Change it and try again."
