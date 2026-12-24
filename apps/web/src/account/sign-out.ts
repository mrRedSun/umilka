/** Signs this browser out, from wherever the learner is. */
import { signOut } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { SignOut } from "../server/contracts.ts"
import { enter } from "./enter.ts"
import { generalWords } from "./words.ts"

/** Loads the sign-in page. It resolves only when that did not happen, to the reason. */
export const signOutHere = async (): Promise<string> => {
  const result = await call(signOut, SignOut, {})
  return result.ok ? (await enter("/sign-in?left=true")).form : generalWords(result.error)
}
