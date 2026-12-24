/** Who sees the admin pages. The server decides again for every call. */
import { notFound, redirect } from "@tanstack/react-router"
import { loadVisitor, toSignIn, type Waiting } from "../account/visitor.ts"
import type { Visitor } from "../lib/visitor.ts"

interface Place extends Waiting {
  readonly location: { readonly href: string }
}

/** For everybody who is no admin these pages do not exist. */
const loadAdmin = async ({ location, abortController }: Place): Promise<{ visitor: Visitor; ready: boolean }> => {
  const visitor = await loadVisitor({ abortController })
  if (!visitor.accounts) throw notFound()
  if (visitor.learner === null) throw toSignIn(location)
  if (visitor.learner.admin === "no") throw notFound()
  return { visitor, ready: visitor.learner.admin === "yes" }
}

/** /admin: on to the pages, or to the identity provider first. */
export const adminDoor = async (place: Place): Promise<{ readonly signOn: string | null }> => {
  const { visitor, ready } = await loadAdmin(place)
  if (ready) throw redirect({ to: "/admin/users", search: {} })
  return { signOn: visitor.signOn }
}

export const needAdmin = async (place: Place): Promise<void> => {
  if (!(await loadAdmin(place)).ready) throw redirect({ to: "/admin" })
}
