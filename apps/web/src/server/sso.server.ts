/**
 * GET /auth/sso: where the identity provider sends the browser back. It always takes the state cookie
 * away, and answers with a redirect to a page of this site that says how it went. Nothing from the
 * provider's answer is repeated to the browser but the problem's name.
 */
import { getCookie } from "@tanstack/react-start/server"
import { Auth, SingleSignOn, type SsoOutcome } from "@workspace/app"
import { brand } from "@workspace/brand"
import { Cause, Effect, Exit, Option, Redacted } from "effect"
import { returnPath } from "../lib/return-path.ts"
import { clientOf } from "./client-address.ts"
import { runtime } from "./runtime.ts"
import { noSsoStateCookie, sessionCookie } from "./session-cookie.ts"

const cookieOf = (name: string) => Option.map(Option.fromNullishOr(getCookie(name)), Redacted.make)

/** Short and plain: anything longer than a code or a state is not one. */
const param = (url: URL, name: string): string | null => {
  const value = url.searchParams.get(name)
  return value === null || value.length > 2048 ? null : value
}

const answer = (location: string, cookies: ReadonlyArray<string>) => {
  const headers = new Headers({ location, "cache-control": "no-store" })
  for (const cookie of cookies) headers.append("set-cookie", cookie)
  return new Response(null, { status: 303, headers })
}

const where = (outcome: SsoOutcome): string => {
  switch (outcome._tag) {
    case "SignedIn":
      return outcome.to === null ? "/" : returnPath(outcome.to)
    case "Linked":
      return "/settings?sso=linked"
    case "Failed":
      return outcome.intent === "Link" ? `/settings?sso=${outcome.problem}` : `/sign-in?sso=${outcome.problem}`
    case "JoinFailed":
      // Back to the link's own page, with its token where a link carries it: after the #.
      return `/${outcome.purpose}?sso=${outcome.problem}#${Redacted.value(outcome.token)}`
  }
}

export const ssoCallback = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  const session = cookieOf(brand.sessionCookie)
  const program = Effect.gen(function* () {
    const sso = yield* Effect.serviceOption(SingleSignOn)
    if (Option.isNone(sso)) return answer("/sign-in", [noSsoStateCookie])
    const account = yield* Effect.option(Auth.use((auth) => auth.authorize(session, "account")))
    const outcome = yield* sso.value.complete(
      { code: param(url, "code"), state: param(url, "state"), error: param(url, "error") },
      cookieOf(brand.oidcStateCookie),
      Option.getOrNull(account),
      { address: clientOf(request), session },
    )
    const cookies = [noSsoStateCookie]
    if (outcome._tag === "SignedIn") cookies.push(sessionCookie(outcome.session, Date.now()))
    return answer(where(outcome), cookies)
  })
  const exit = await runtime.runPromiseExit(
    Effect.tapCause(program, (cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("single sign-on could not finish", cause),
    ),
    { signal: request.signal },
  )
  return Exit.isSuccess(exit) ? exit.value : answer("/sign-in?sso=unavailable", [noSsoStateCookie])
}
