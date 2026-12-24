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
} from "@workspace/app"
import { brand } from "@workspace/brand"
import { type Context, Effect, Option, Redacted } from "effect"
import { type Keyboard, keyboardOf } from "../lib/keyboard.ts"
import { type CallRequest, handle, handlePublic } from "./bridge.ts"
import type { WireEnvelope } from "./call.ts"
import { clientOf } from "./client-address.ts"
import type { Contract } from "./contracts.ts"
import { nameCall } from "./request-names.ts"
import { type AppServices, runtime } from "./runtime.ts"
import { noSessionCookie, sessionCookie, ticketCookie } from "./session-cookie.ts"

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

/** Who is looking, and with which keyboard. Grants nothing. */
export const serveVisitor =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E, EE>,
    run: (input: I, session: CallRequest["session"], keyboard: Keyboard) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    const keyboard = keyboardOf(getRequest().headers)
    return handlePublic(runtime, contract, (input) => run(input, request.session, keyboard), data, request)
  }

/** What a call to do with accounts gets besides its input. */
export interface Door {
  readonly accounts: Accounts["Service"]
  readonly client: Client
  /** NotFound without an identity provider. */
  readonly signOn: Effect.Effect<SingleSignOn["Service"], NotFound>
  /** Gives the browser this session, or takes the one it has. Sent only when the call succeeds. */
  readonly setSession: (session: IssuedSession | null) => Effect.Effect<void>
  /** For a visitor who leaves for the identity provider. Sent like the session. */
  readonly setTicket: (ticket: Redacted.Redacted<string>) => Effect.Effect<void>
}

/** With the development learner there are no accounts, and every one of these calls is a "not found". */
const found = <I, S>(service: Context.Service<I, S>, what: string) =>
  Effect.flatMap(
    Effect.serviceOption(service),
    Option.match({ onNone: () => Effect.fail(new NotFound({ what })), onSome: Effect.succeed }),
  )

const throughTheDoor = async (
  { session }: CallRequest,
  answer: (door: Effect.Effect<Door, NotFound>) => Promise<WireEnvelope>,
): Promise<WireEnvelope> => {
  const cookies = new Set<string>()
  const client = { address: clientOf(getRequest()), session }
  const setSession = (issued: IssuedSession | null) =>
    Effect.sync(() => {
      cookies.add(issued === null ? noSessionCookie : sessionCookie(issued, Date.now()))
    })
  const setTicket = (ticket: Redacted.Redacted<string>) => Effect.sync(() => cookies.add(ticketCookie(ticket)))
  const signOn = found(SingleSignOn, "single sign-on")
  const envelope = await answer(
    Effect.map(found(Accounts, "accounts"), (accounts) => ({ accounts, client, signOn, setSession, setTicket })),
  )
  if (envelope.ok) for (const cookie of cookies) appendResponseHeader("Set-Cookie", cookie)
  return envelope
}

/** Sign-in and one-time links: open to everybody, because they are the way in. */
export const serveDoor =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E | NotFound, EE>,
    run: (input: I, door: Door) => Effect.Effect<A, E | NotFound, AppServices>,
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

/** The admin pages. */
export const serveAdmin =
  <I, II, A, AE, E, EE>(
    contract: Contract<"admin", I, II, A, AE, E | NotFound, EE>,
    run: (
      input: I,
      auth: Authorized<"admin">,
      admin: Administration["Service"],
      client: Client,
    ) => Effect.Effect<A, E | NotFound, AppServices>,
  ): Handler<I> =>
  ({ data }) => {
    const request = currentCall(contract.name)
    const client = { address: clientOf(getRequest()), session: request.session }
    return handle(
      runtime,
      contract,
      (input, auth) =>
        Effect.flatMap(found(Administration, "administration"), (admin) => run(input, auth, admin, client)),
      data,
      request,
    )
  }
