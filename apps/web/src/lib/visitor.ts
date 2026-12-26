/** Whom this page was made for. The root route loads it once; signing in or out loads a new page. */
import { getRouteApi } from "@tanstack/react-router"
import type { CourseName } from "@workspace/app"
import type { Keyboard } from "./keyboard.ts"

export interface Visitor {
  readonly learner: {
    readonly username: string
    readonly displayName: string
    /** `needs-sso`: an admin who has to sign in with single sign-on first. */
    readonly admin: "yes" | "needs-sso" | "no"
  } | null
  /** Empty for somebody who is not signed in. */
  readonly courses: ReadonlyArray<CourseName>
  /** False with the development learner, who has no account to look after. */
  readonly accounts: boolean
  readonly passwords: boolean
  /** What to call the identity provider. Null without one. */
  readonly signOn: string | null
  /** The one the page names keys for. */
  readonly keyboard: Keyboard
  /** Of umilka. "development" when no release runs. */
  readonly version: string
}

const nobody: Visitor = {
  learner: null,
  courses: [],
  accounts: false,
  passwords: false,
  signOn: null,
  keyboard: "pc",
  // Not known, so the footer does not say it.
  version: "",
}
const root = getRouteApi("__root__")

export const useVisitor = (): Visitor => {
  // The page that says something broke is drawn without it.
  const visitor: Visitor | undefined = root.useLoaderData()
  return visitor ?? nobody
}

/** The same outside React, for the header of every call (start.ts). In the browser only. */
export const page: { learner: string | null } = { learner: null }
