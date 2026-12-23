/** Server functions of the account pages, one per contract, as in functions.ts. */
import { createServerFn } from "@tanstack/react-start"
import { Accounts, Auth, type SignInResult, SingleSignOn } from "@workspace/app"
import { Effect, Option } from "effect"
import { returnPath } from "../lib/return-path.ts"
import {
  BeginSso,
  BeginSsoLink,
  BeginTotp,
  ChangePassword,
  ConfirmTotp,
  CreateAccount,
  DisableTotp,
  GetAccount,
  GetIdentities,
  GetVisitor,
  InspectLink,
  ResetPassword,
  SignIn,
  SignOut,
  SignOutOthers,
  UnlinkIdentity,
} from "./contracts.ts"
import { type Door, decodeInput, serveAccount, serveDoor, serveVisitor, singleSignOn } from "./rpc.server.ts"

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
        sso: Effect.map(
          Effect.serviceOption(SingleSignOn),
          Option.match({ onNone: () => null, onSome: ({ label }) => ({ label }) }),
        ),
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

const toProvider = ({ redirect }: { readonly redirect: URL }) => ({ redirect: redirect.href })

export const beginSso = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginSso))
  .handler(
    serveDoor(BeginSso, (input, { setSsoState }) =>
      Effect.gen(function* () {
        const sso = yield* singleSignOn
        const start = yield* sso.begin(
          input.intent === "sign-in"
            ? { _tag: "SignIn", to: input.to === null ? null : returnPath(input.to) }
            : { _tag: "Join", ...input },
          null,
        )
        yield* setSsoState(start)
        return toProvider(start)
      }),
    ),
  )

export const beginSsoLink = createServerFn({ method: "POST" })
  .validator(decodeInput(BeginSsoLink))
  .handler(
    serveAccount(BeginSsoLink, (_input, auth, { setSsoState }) =>
      Effect.gen(function* () {
        const start = yield* (yield* singleSignOn).begin({ _tag: "Link" }, auth)
        yield* setSsoState(start)
        return toProvider(start)
      }),
    ),
  )

export const getIdentities = createServerFn({ method: "POST" })
  .validator(decodeInput(GetIdentities))
  .handler(serveAccount(GetIdentities, (_input, auth) => Effect.flatMap(singleSignOn, (sso) => sso.identities(auth))))

export const unlinkIdentity = createServerFn({ method: "POST" })
  .validator(decodeInput(UnlinkIdentity))
  .handler(
    serveAccount(UnlinkIdentity, (input, auth, { client }) =>
      Effect.as(
        Effect.flatMap(singleSignOn, (sso) => sso.unlink(auth, input, client)),
        null,
      ),
    ),
  )
