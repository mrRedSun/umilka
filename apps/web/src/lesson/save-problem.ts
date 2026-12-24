/**
 * What an answer to a save means for the next one, and how the page says it. The one place that
 * decides whether to try again: workspace.ts only acts on the tag.
 */
import type { Forbidden, NotFound, Unauthenticated } from "@workspace/app"
import type { ExecutionRefused } from "@workspace/domain"
import { inputRefusedWords, stepChangedWords } from "../lib/call-failed.ts"
import type { CallFailed, InputRefused } from "../server/call.ts"
import type { SaveProblem, SaveState, Snapshot } from "./workspace.ts"

export type SaveError = ExecutionRefused | NotFound | Forbidden | Unauthenticated | CallFailed | InputRefused

export const problemOf = (error: SaveError): SaveProblem => {
  switch (error._tag) {
    case "CallFailed":
      return { _tag: "Retrying", signedOut: false }
    // They can sign in again in another tab.
    case "Unauthenticated":
      return { _tag: "Retrying", signedOut: true }
    case "ExecutionRefused":
      return { _tag: "Refused", detail: error.detail }
    case "InputRefused":
      return { _tag: "Refused", detail: inputRefusedWords }
    case "NotFound":
      return { _tag: "Stopped", words: stepChangedWords }
    case "Forbidden":
      return { _tag: "Stopped", words: "This account may not save here." }
  }
}

const notBuffered = "This browser could not keep a copy either, so"

/** Beside the code, in a live region. */
export const saveWords = ({ save, buffered }: Pick<Snapshot, "save" | "buffered">): string => {
  switch (save._tag) {
    case "Saved":
      return "Saved"
    case "Unsaved":
      return "Saving"
    case "Retrying": {
      const words = `Not saved yet.${save.signedOut ? " You are signed out." : ""} Trying again.`
      return buffered ? words : `${words} ${notBuffered} closing the page loses it.`
    }
    case "Refused":
      return buffered
        ? `Not saved: ${save.detail}`
        : `Not saved: ${save.detail}. ${notBuffered} closing the page loses it.`
    case "Stopped":
      // The words may ask for a reload, which would lose what only this page has.
      return buffered
        ? `Not saved. ${save.words}`
        : `Not saved. ${save.words} ${notBuffered} copy your code before you reload or close the page.`
  }
}

/** Why `:w` did not write, or null when it did. */
export const notWrittenWords = (save: SaveState): string | null => {
  switch (save._tag) {
    case "Saved":
    case "Unsaved":
      return null
    case "Retrying":
      return `${save.signedOut ? "you are signed out" : "the server cannot be reached"}. Trying again.`
    case "Refused":
      return save.detail
    case "Stopped":
      return save.words
  }
}
