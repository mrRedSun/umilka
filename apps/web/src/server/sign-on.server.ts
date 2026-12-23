/**
 * Back from the identity provider. A page load, not a call, so it answers with the next page to load:
 * where the visitor wanted to go, or the page they left from with what went wrong in a word.
 */
import { getCookie } from "@tanstack/react-start/server"
import { Auth, SingleSignOn } from "@workspace/app"
import { brand } from "@workspace/brand"
import { Effect, Exit, Option, Redacted } from "effect"
import { returnPath } from "../lib/return-path.ts"
import { clientOf } from "./client-address.ts"
import { runtime } from "./runtime.ts"
import { noTicketCookie, sessionCookie } from "./session-cookie.ts"

const cookie = (name: string) => Option.map(Option.fromNullishOr(getCookie(name)), Redacted.make)

/** The ticket is spent, whatever came of it. */
const goTo = (location: string, ...cookies: ReadonlyArray<string>) => {
  const headers = new Headers({ location, "cache-control": "no-store" })
  for (const one of [noTicketCookie, ...cookies]) headers.append("set-cookie", one)
  return new Response(null, { status: 303, headers })
}

export const signOnResponse = async (request: Request): Promise<Response> => {
  const query = Redacted.make(new URL(request.url).search)
  const program = Effect.gen(function* () {
    const service = yield* Effect.serviceOption(SingleSignOn)
    if (Option.isNone(service)) return new Response("Not found", { status: 404 })
    const session = cookie(brand.sessionCookie)
    const account = yield* Effect.option(Auth.use((auth) => auth.authorize(session, "account")))
    const client = { address: clientOf(request), session }
    return yield* Effect.match(
      service.value.complete(query, cookie(brand.oidcStateCookie), Option.getOrNull(account), client),
      {
        onSuccess: (result) =>
          result._tag === "Linked"
            ? goTo("/settings")
            : goTo(returnPath(result.to), sessionCookie(result.session, Date.now())),
        onFailure: ({ problem, during }) => goTo(`${during === "link" ? "/settings" : "/sign-in"}?problem=${problem}`),
      },
    )
  }).pipe(Effect.tapDefect((cause) => Effect.logError("a single sign-on failed", cause)))
  const exit = await runtime.runPromiseExit(program, { signal: request.signal })
  return Exit.isSuccess(exit) ? exit.value : goTo("/sign-in?problem=unavailable")
}
