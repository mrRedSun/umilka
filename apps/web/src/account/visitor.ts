/** What the loaders of pages ask about whoever is looking, and what a page makes of an answer. */
import { notFound, redirect } from "@tanstack/react-router"
import { Option, Schema } from "effect"
import { returnPath } from "../lib/return-path.ts"
import type { Visitor } from "../lib/visitor.ts"
import { getVisitor } from "../server/account-functions.ts"
import { call, type Envelope } from "../server/call.ts"
import { type Contract, type ContractCapability, GetVisitor } from "../server/contracts.ts"

/** What a loader is given: aborted when nobody waits for the page any more. */
export interface Waiting {
  readonly abortController: AbortController
}

/** To the sign-in page, and from there back to where the visitor wanted to go. */
export const toSignIn = ({ href }: { readonly href: string }) => {
  const to = returnPath(href)
  return redirect({ to: "/sign-in", search: to === "/" ? {} : { to } })
}

/** What the address names. An id that could be nobody's is one that is not found. */
export const named = <A, E>(schema: Schema.Codec<A, E>, address: unknown): A => {
  const id = Schema.decodeUnknownOption(schema)(address)
  if (Option.isNone(id)) throw notFound()
  return id.value
}

/**
 * What a loader was answered. Otherwise the page is one that is not there, the sign-in page when `location` says
 * where to come back to, or the page that says something broke.
 */
export const answerOf = <A, E extends { readonly _tag: string }>(
  result: Envelope<A, E>,
  location?: { readonly href: string },
): A => {
  if (result.ok) return result.value
  const { _tag } = result.error
  if (_tag === "NotFound") throw notFound()
  if (_tag === "Unauthenticated" && location !== undefined) throw toSignIn(location)
  throw new Error(`no answer: ${_tag}`)
}

/** The loader of a page that asks one question, whatever its address is. */
export const loadAnswer =
  <C extends ContractCapability, A, AE, E extends { readonly _tag: string }, EE>(
    fn: Parameters<typeof call>[0],
    contract: Contract<C, Record<never, never>, Record<never, never>, A, AE, E, EE>,
  ) =>
  async ({ abortController: { signal } }: Waiting): Promise<A> =>
    answerOf(await call(fn, contract, {}, { signal }))

export const loadVisitor: (waiting: Waiting) => Promise<Visitor> = loadAnswer(getVisitor, GetVisitor)

/** With the development learner the account pages do not exist. */
export const needAccounts = async (waiting: Waiting): Promise<Visitor> => {
  const visitor = await loadVisitor(waiting)
  if (!visitor.accounts) throw notFound()
  return visitor
}
