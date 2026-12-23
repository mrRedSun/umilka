/** What the account pages say when something is refused. None of it tells whether an account exists. */
import type { CallFailed } from "../server/call.ts"

const minute = 60_000

export const waitWords = (ms: number): string => {
  const [count, unit] = ms <= minute ? [Math.ceil(ms / 1000), "second"] : [Math.ceil(ms / minute), "minute"]
  return `Too many tries. Try again in ${count} ${unit}${count === 1 ? "" : "s"}.`
}

export const wrongCode =
  "That code did not work. Each one works once, for about 30 seconds. Try the one your app shows now."

type Common =
  | { readonly _tag: "RateLimited"; readonly retryAfterMs: number }
  | { readonly _tag: "Unauthenticated" | "Forbidden" | "NotFound" }
  | CallFailed

/** For everything that is about no field in particular. */
export const generalWords = (error: Common): string => {
  switch (error._tag) {
    case "RateLimited":
      return waitWords(error.retryAfterMs)
    case "CallFailed":
      return error.status === null
        ? "The server cannot be reached. Check your connection and try again."
        : "Something went wrong on the server. Try again."
    case "Unauthenticated":
      return "You are signed out. Sign in and try again."
    case "Forbidden":
    case "NotFound":
      return "This is not available here."
  }
}
