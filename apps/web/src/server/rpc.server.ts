/**
 * Binds the bridge to the current request and the one runtime. Server only: the Start compiler
 * removes handler bodies from client bundles, and its import protection fails the build if client
 * code reaches this file. Every server function is declared at module top level, as in functions.ts.
 */
import { appendResponseHeader, getCookie, getRequest } from "@tanstack/react-start/server"
import {
  Accounts,
  Administration,
  type Authorized,
  type Capability,
  type Client,
  type IssuedSession,
  NotFound,
  SingleSignOn,
  type SsoStart,
} from "@workspace/app"
import { brand } from "@workspace/brand"
import { Effect, Option, Redacted } from "effect"
import { type CallRequest, handle, handlePublic } from "./bridge.ts"
import type { WireEnvelope } from "./call.ts"
import { clientOf } from "./client-address.ts"
import type { Contract } from "./contracts.ts"
import { nameCall } from "./request-names.ts"
import { type AppServices, runtime } from "./runtime.ts"
import { noSessionCookie, sessionCookie, ssoStateCookie } from "./session-cookie.ts"

export { decodeInput } from "./bridge.ts"

const currentCall = (name: string): CallRequest => {
  const request = getRequest()
  nameCall(request, name)
  return {
    session: Option.map(Option.fromNullishOr(getCookie(brand.sessionCookie)), Redacted.make),
    learner: request.headers.get(brand.learnerHeader),
    signal: request.signal,
  }
}

type Handler<I> = (options: { readonly data: I }) => Promise<WireEnvelope>

export const serve =
  <C extends Capability, I, II, A, AE, E, EE>(
    contract: Contract<C, I, II, A, AE, E, EE>,
    run: (input: I, auth: Authorized<C>) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) =>
    handle(runtime, contract, run, data, currentCall(contract.name))

export const servePublic =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E, EE>,
    run: (input: I, auth: Authorized<"learn"> | null) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) =>
    handlePublic(runtime, contract, run, data, currentCall(contract.name))

/** Who is looking, for a page's header. Grants nothing. */
export const serveVisitor =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E, EE>,
    run: (input: I, session: CallRequest["session"]) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    return handlePublic(runtime, contract, (input) => run(input, request.session), data, request)
  }

/** What a call to do with accounts gets besides its input. */
export interface Door {
  readonly accounts: Accounts["Service"]
  readonly client: Client
  /** Gives the browser this session, or takes the one it has. Sent only when the call succeeds. */
  readonly setSession: (session: IssuedSession | null) => Effect.Effect<void>
  /** Gives the browser what it carries to the identity provider and back. Sent only when the call succeeds. */
  readonly setSsoState: (start: SsoStart) => Effect.Effect<void>
}

/** With the development learner there are no accounts, and every one of these calls is a "not found". */
const accounts = Effect.flatMap(
  Effect.serviceOption(Accounts),
  Option.match({ onNone: () => Effect.fail(new NotFound({ what: "accounts" })), onSome: Effect.succeed }),
)

const throughTheDoor = async (
  { session }: CallRequest,
  answer: (door: Effect.Effect<Door, NotFound>) => Promise<WireEnvelope>,
): Promise<WireEnvelope> => {
  const cookies = new Map<string, string>()
  const client = { address: clientOf(getRequest()), session }
  const setSession = (issued: IssuedSession | null) =>
    Effect.sync(() => {
      cookies.set("session", issued === null ? noSessionCookie : sessionCookie(issued, Date.now()))
    })
  const setSsoState = ({ cookie, expiresAt }: SsoStart) =>
    Effect.sync(() => {
      cookies.set("sso", ssoStateCookie(cookie, expiresAt, Date.now()))
    })
  const envelope = await answer(
    Effect.map(accounts, (service) => ({ accounts: service, client, setSession, setSsoState })),
  )
  if (envelope.ok) for (const cookie of cookies.values()) appendResponseHeader("Set-Cookie", cookie)
  return envelope
}

/** Sign-in and one-time links: open to everybody, because they are the way in. */
export const serveDoor =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E | NotFound, EE>,
    run: (input: I, door: Door) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    return throughTheDoor(request, (door) =>
      handlePublic(runtime, contract, (input) => Effect.flatMap(door, (d) => run(input, d)), data, request),
    )
  }

/** A learner's own account. `session` is the one the call was authorized with. */
export const serveAccount =
  <I, II, A, AE, E, EE>(
    contract: Contract<"account", I, II, A, AE, E | NotFound, EE>,
    run: (
      input: I,
      auth: Authorized<"account">,
      door: Door & { readonly session: Redacted.Redacted<string> },
    ) => Effect.Effect<A, E | NotFound, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    return throughTheDoor(request, (door) =>
      handle(
        runtime,
        contract,
        (input, auth) =>
          Effect.gen(function* () {
            const d = yield* door
            if (Option.isNone(request.session)) return yield* Effect.die("authorized without a session")
            return yield* run(input, auth, { ...d, session: request.session.value })
          }),
        data,
        request,
      ),
    )
  }

/** With the development learner there is no Administration either. Nobody gets this far then: no one is an admin. */
const administration = Effect.flatMap(
  Effect.serviceOption(Administration),
  Option.match({ onNone: () => Effect.fail(new NotFound({ what: "administration" })), onSome: Effect.succeed }),
)

/** The admin pages. What an admin does is written down with the network it came from. */
export const serveAdmin =
  <I, II, A, AE, E, EE>(
    contract: Contract<"admin", I, II, A, AE, E | NotFound, EE>,
    run: (
      input: I,
      auth: Authorized<"admin">,
      office: { readonly administration: Administration["Service"]; readonly client: Client },
    ) => Effect.Effect<A, E | NotFound, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    const client = { address: clientOf(getRequest()), session: request.session }
    return handle(
      runtime,
      contract,
      (input, auth) =>
        Effect.flatMap(administration, (service) => run(input, auth, { administration: service, client })),
      data,
      request,
    )
  }

/** Where there is no provider configured, every single sign-on call is a "not found". */
export const singleSignOn = Effect.flatMap(
  Effect.serviceOption(SingleSignOn),
  Option.match({ onNone: () => Effect.fail(new NotFound({ what: "single sign-on" })), onSome: Effect.succeed }),
)
