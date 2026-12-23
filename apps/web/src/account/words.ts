/** What the account pages say when something is refused. None of it tells whether an account exists. */
import type { SignOnProblem } from "@workspace/app"
import { callFailedWords, inputRefusedWords } from "../lib/call-failed.ts"
import type { CallFailed, InputRefused } from "../server/call.ts"

const minute = 60_000

export const waitWords = (ms: number): string => {
  const [count, unit] = ms <= minute ? [Math.ceil(ms / 1000), "second"] : [Math.ceil(ms / minute), "minute"]
  return `Too many tries. Try again in ${count} ${unit}${count === 1 ? "" : "s"}.`
}

export const wrongCode =
  "That code did not work. Each one works once, for about 30 seconds. Try the one your app shows now."

type Common =
  | { readonly _tag: "RateLimited"; readonly retryAfterMs: number }
  | { readonly _tag: "Unauthenticated" | "NotFound" | "SignOnUnavailable" }
  | { readonly _tag: "Forbidden"; readonly need?: string }
  | CallFailed
  | InputRefused

/** For everything that is about no field in particular. */
export const generalWords = (error: Common): string => {
  switch (error._tag) {
    case "RateLimited":
      return waitWords(error.retryAfterMs)
    case "CallFailed":
      return callFailedWords(error)
    case "InputRefused":
      return inputRefusedWords
    case "Unauthenticated":
      return "You are signed out. Sign in and try again."
    case "SignOnUnavailable":
      return "Single sign-on does not answer. Try again in a moment."
    case "Forbidden":
      return error.need === "admin-sso"
        ? "An admin does this only after signing in with single sign-on."
        : "This is not available here."
    case "NotFound":
      return "This is not available here."
  }
}

const problems: Readonly<Record<SignOnProblem, string>> = {
  refused: "That did not sign you in. No account here is linked to it, or the account is disabled.",
  cancelled: "You were not signed in, because the request was declined there.",
  unavailable: "Single sign-on does not answer. Try again in a moment.",
  stale: "That took too long, or another attempt began after it. Try again.",
  "link-invalid": "Your invite was used meanwhile, or is too old. Ask whoever sent it for a new one.",
  "username-taken": "Somebody took that username meanwhile. Open your invite again and choose another.",
  "identity-taken": "That single sign-on account belongs to another account here.",
  "already-linked": "Your account is linked to another one there. Unlink that one first.",
  "signed-out": "You were signed out meanwhile, so nothing was linked. Try again.",
  "needs-sso": "An admin does this only after signing in with single sign-on.",
}

/** The word in the address after coming back with nothing. */
export const signOnProblem = (word: unknown): SignOnProblem | undefined =>
  Object.keys(problems).find((known): known is SignOnProblem => known === word)
export const signOnWords = (problem: SignOnProblem): string => problems[problem]
