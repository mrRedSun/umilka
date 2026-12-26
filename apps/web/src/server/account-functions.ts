/** Server functions of the account pages, one per contract, as in functions.ts. */
import { createServerFn } from "@tanstack/react-start"
import { Accounts, Auth, Learning, type SignInResult, SingleSignOn } from "@workspace/app"
import { Effect, Option, type Redacted } from "effect"
import { returnPath } from "../lib/return-path.ts"
import {
  BeginAccount,
  BeginLink,
  BeginSignOn,
  BeginTotp,
  ChangePassword,
  ConfirmTotp,
  CreateAccount,
  DisableTotp,
  GetAccount,
  GetVisitor,
  InspectLink,
  ResetPassword,
  SignIn,
  SignOut,
  SignOutOthers,
  Unlink,
} from "./contracts.ts"
import { type Door, decodeInput, serveAccount, serveDoor, serveVisitor } from "./rpc.server.ts"
import { Release } from "./runtime.ts"

const enter = (result: SignInResult, { setSession }: Door) =>
  result._tag === "SignedIn"
    ? Effect.as(setSession(result.session), "signed-in" as const)
    : Effect.succeed("code-needed" as const)

export const getVisitor = createServerFn({ method: "POST" })
  .validator(decodeInput(GetVisitor))
  .handler(
    serveVisitor(GetVisitor, (_input, session, keyboard) =>
      Effect.gen(function* () {
        const learner = Option.getOrNull(yield* Auth.use((auth) => auth.whoami(session)))
        const accounts = yield* Effect.serviceOption(Accounts)
        const signOn = yield* Effect.serviceOption(SingleSignOn)
        return {
          learner,
          courses: learner === null ? [] : yield* Learning.use((l) => l.names),
          accounts: Option.isSome(accounts),
          passwords: Option.exists(accounts, ({ passwordLogin }) => passwordLogin),
          signOn: Option.getOrNull(Option.map(signOn, ({ label }) => label)),
          keyboard,
          version: yield* Release.use((release) => Effect.succeed(release.version)),
        }
      }),
    ),
  )

export const signIn = createServerFn({ method: "POST" })
  .validator(decodeInput(SignIn))
  .handler(
    serveDoor(SignIn, (input, door) =>
      Effect.flatMap(door.accounts.signIn(input, door.client), (result) => enter(result, door)),
    ),
  )

export const signOut = createServerFn({ method: "POST" })
  .validator(decodeInput(SignOut))
  .handler(
    serveDoor(SignOut, (_input, { accounts, client, setSession }) =>
      Effect.gen(function* () {
        if (Option.isSome(client.session)) yield* accounts.signOut(client.session.value, client)
        yield* setSession(null)
        return null
      }),
    ),
  )

export const inspectLink = createServerFn({ method: "POST" })
  .validator(decodeInput(InspectLink))
  .handler(serveDoor(InspectLink, ({ token, purpose }, { accounts }) => accounts.inspectLink(token, purpose)))

export const createAccount = createServerFn({ method: "POST" })
  .validator(decodeInput(CreateAccount))
  .handler(
    serveDoor(CreateAccount, (input, { accounts, client, setSession }) =>
      Effect.as(Effect.flatMap(accounts.createAccount(input, client), setSession), null),
    ),
  )

export const resetPassword = createServerFn({ method: "POST" })
  .validator(decodeInput(ResetPassword))
  .handler(
    serveDoor(ResetPassword, (input, door) =>
      Effect.flatMap(door.accounts.resetPassword(input, door.client), (result) => enter(result, door)),
    ),
  )

export const getAccount = createServerFn({ method: "POST" })
  .validator(decodeInput(GetAccount))
  .handler(
    serveAccount(GetAccount, (_input, auth, { accounts, signOn, session }) =>
      Effect.gen(function* () {
        const identities = Effect.flatMap(signOn, (service) => service.identities(auth))
        return {
          ...(yield* accounts.overview(auth, session)),
          identities: yield* Effect.catchTag(identities, "NotFound", () => Effect.succeed([])),
        }
      }),
    ),
  )

export const changePassword = createServerFn({ method: "POST" })
  .validator(decodeInput(ChangePassword))
  .handler(
    serveAccount(ChangePassword, (input, auth, { accounts, session, client }) =>
      Effect.as(accounts.changePassword(auth, input, session, client), null),
    ),
  )

export const signOutOthers = createServerFn({ method: "POST" })
  .validator(decodeInput(SignOutOthers))
  .handler(
    serveAccount(SignOutOthers, (_input, auth, { accounts, session, client }) =>
      Effect.as(accounts.signOutOthers(auth, session, client), null),
    ),
  )

export const beginTotp = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginTotp))
  .handler(serveAccount(BeginTotp, (_input, auth, { accounts }) => accounts.beginTotp(auth)))

export const confirmTotp = createServerFn({ method: "POST" })
  .validator(decodeInput(ConfirmTotp))
  .handler(
    serveAccount(ConfirmTotp, ({ code }, auth, { accounts, client }) =>
      Effect.as(accounts.confirmTotp(auth, code, client), null),
    ),
  )

export const disableTotp = createServerFn({ method: "POST" })
  .validator(decodeInput(DisableTotp))
  .handler(
    serveAccount(DisableTotp, ({ code }, auth, { accounts, client }) =>
      Effect.as(accounts.disableTotp(auth, code, client), null),
    ),
  )

/** The visitor leaves with a ticket that only this browser has. */
const leave = <E>(
  begun: Effect.Effect<{ readonly redirect: URL; readonly ticket: Redacted.Redacted<string> }, E>,
  { setTicket }: Door,
) =>
  Effect.gen(function* () {
    const { redirect, ticket } = yield* begun
    yield* setTicket(ticket)
    return { redirect: redirect.href }
  })

export const beginSignOn = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginSignOn))
  .handler(
    serveDoor(BeginSignOn, ({ to }, door) =>
      Effect.gen(function* () {
        const { begin } = yield* door.signOn
        const intent = { _tag: "SignIn", to: returnPath(to) } as const
        const refused = { Forbidden: Effect.die, LinkInvalid: Effect.die, UsernameTaken: Effect.die }
        return yield* leave(begin(intent, null, door.client).pipe(Effect.catchTags(refused)), door)
      }),
    ),
  )

export const beginAccount = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginAccount))
  .handler(
    serveDoor(BeginAccount, (input, door) =>
      Effect.gen(function* () {
        const { begin } = yield* door.signOn
        const begun = begin({ _tag: "CreateAccount", ...input }, null, door.client)
        return yield* leave(Effect.catchTag(begun, "Forbidden", Effect.die), door)
      }),
    ),
  )

export const beginLink = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginLink))
  .handler(
    serveAccount(BeginLink, (_input, auth, door) =>
      Effect.gen(function* () {
        const { begin } = yield* door.signOn
        const refused = { LinkInvalid: Effect.die, UsernameTaken: Effect.die }
        return yield* leave(begin({ _tag: "Link" }, auth, door.client).pipe(Effect.catchTags(refused)), door)
      }),
    ),
  )

export const unlink = createServerFn({ method: "POST" })
  .validator(decodeInput(Unlink))
  .handler(
    serveAccount(Unlink, (identity, auth, { signOn, session, client }) =>
      Effect.as(
        Effect.flatMap(signOn, (service) => service.unlink(auth, identity, session, client)),
        null,
      ),
    ),
  )
