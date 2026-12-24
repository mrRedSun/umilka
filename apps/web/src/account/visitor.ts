/** What the loaders of pages ask about whoever is looking. */
import { notFound, redirect } from "@tanstack/react-router"
import { returnPath } from "../lib/return-path.ts"
import type { Visitor } from "../lib/visitor.ts"
import { getVisitor } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { GetVisitor } from "../server/contracts.ts"

/** What a loader is given: aborted when nobody waits for the page any more. */
export interface Waiting {
  readonly abortController: AbortController
}

export const loadVisitor = async ({ abortController: { signal } }: Waiting): Promise<Visitor> => {
  const result = await call(getVisitor, GetVisitor, {}, { signal })
  if (result.ok) return result.value
  throw new Error("the visitor could not be loaded")
}

/** With the development learner the account pages do not exist. */
export const needAccounts = async (waiting: Waiting): Promise<Visitor> => {
  const visitor = await loadVisitor(waiting)
  if (!visitor.accounts) throw notFound()
  return visitor
}

/** To the sign-in page, and from there back to where the visitor wanted to go. */
export const toSignIn = ({ href }: { readonly href: string }) => {
  const to = returnPath(href)
  return redirect({ to: "/sign-in", search: to === "/" ? {} : { to } })
}
