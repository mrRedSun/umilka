/** Whom this page was made for. The root route loads it once; signing in or out loads a new page. */
import { getRouteApi } from "@tanstack/react-router"

export interface Visitor {
  readonly learner: { readonly username: string; readonly displayName: string } | null
  /** False with the development learner, who has no account to look after. */
  readonly accounts: boolean
  /** Where there is single sign-on: what its button says. */
  readonly sso: { readonly label: string } | null
}

const nobody: Visitor = { learner: null, accounts: false, sso: null }
const root = getRouteApi("__root__")

export const useVisitor = (): Visitor => {
  // The page that says something broke is drawn without it.
  const visitor: Visitor | undefined = root.useLoaderData()
  return visitor ?? nobody
}

/** The same outside React, for the header of every call (start.ts). In the browser only. */
export const page: { learner: string | null } = { learner: null }
