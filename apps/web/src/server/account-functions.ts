/** Server functions of the account pages, one per contract, as in functions.ts. */
import { createServerFn } from "@tanstack/react-start"
import { Accounts, Auth, type SignInResult } from "@workspace/app"
import { Effect, Option } from "effect"
import {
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
} from "./contracts.ts"
import { type Door, decodeInput, serveAccount, serveDoor, serveVisitor } from "./rpc.server.ts"

const enter = (result: SignInResult, { setSession }: Door) =>
  result._tag === "SignedIn"
    ? Effect.as(setSession(result.session), "signed-in" as const)
    : Effect.succeed("code-needed" as const)

export const getVisitor = createServerFn({ method: "POST" })
  .validator(decodeInput(GetVisitor))
  .handler(
    serveVisitor(GetVisitor, (_input, session) =>
      Effect.all({
        learner: Effect.map(
          Auth.use((auth) => auth.whoami(session)),
          Option.getOrNull,
        ),
        accounts: Effect.map(Effect.serviceOption(Accounts), Option.isSome),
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
  .handler(serveAccount(GetAccount, (_input, auth, { accounts, session }) => accounts.overview(auth, session)))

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
