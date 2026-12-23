/**
 * Single sign-on against a real OpenID provider over HTTP: the test issuer in issuer.ts. Every way
 * an ID token can be wrong is refused, and an identity is only ever its issuer and subject.
 */
import { afterAll, beforeAll, describe, expect, it } from "@effect/vitest"
import { Auth, type SsoIntent, type SsoOutcome, type SsoStart } from "@workspace/app"
import { DisplayName, Username } from "@workspace/domain"
import { Effect, Layer, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import {
  alive,
  from,
  home,
  join,
  makeSso,
  outcome,
  owner,
  publicOrigin,
  session,
  signIn,
  sso,
  tokenOf,
} from "./accounts-support.ts"
import { type Issuer, type Spoil, startIssuer } from "./issuer.ts"

let issuer: Issuer
beforeAll(async () => {
  issuer = await startIssuer()
})
afterAll(() => issuer.stop())

type World = Layer.Success<ReturnType<typeof makeSso>>
/** On the real clock: the issuer signs its tokens with it. */
const test = (name: string, run: () => Effect.Effect<unknown, unknown, World>, options = { adminRequireSso: true }) =>
  it.effect(name, () =>
    Effect.gen(function* () {
      issuer.spoil = {}
      yield* TestClock.setTime(Date.now())
      return yield* run()
    }).pipe(Effect.provide(Layer.suspend(() => makeSso(issuer, options)))),
  )

const account = (token: Redacted.Redacted<string>) => Auth.use((auth) => auth.authorize(Option.some(token), "account"))
const asAdmin = (token: Redacted.Redacted<string>) => Auth.use((auth) => auth.authorize(Option.some(token), "admin"))

/** A visit to the provider and back, as `subject`, with whatever the browser has. */
const visit = (
  intent: SsoIntent,
  subject: string,
  more: {
    readonly session?: Redacted.Redacted<string>
    readonly spoil?: Spoil
    readonly cookie?: (s: SsoStart) => Option.Option<Redacted.Redacted<string>>
  } = {},
) =>
  Effect.gen(function* () {
    const a = more.session === undefined ? null : yield* account(more.session)
    const start = yield* sso((s) => s.begin(intent, a))
    const { code, state } = issuer.authorize(start.redirect, subject)
    issuer.spoil = more.spoil ?? {}
    const cookie = more.cookie === undefined ? Option.some(start.cookie) : more.cookie(start)
    const client = from("198.51.100.7", more.session ?? null)
    return yield* sso((s) => s.complete({ code, state, error: null }, cookie, a, client))
  })
const signInAs = (subject: string, spoil?: Spoil) =>
  visit({ _tag: "SignIn", to: "/courses/rust" }, subject, spoil === undefined ? {} : { spoil })
const linkTo = (token: Redacted.Redacted<string>, subject: string) =>
  visit({ _tag: "Link" }, subject, { session: token })
const tagOf = (o: SsoOutcome) => (o._tag === "Failed" || o._tag === "JoinFailed" ? `${o._tag} ${o.problem}` : o._tag)
const tokenFrom = (o: SsoOutcome) => {
  if (o._tag !== "SignedIn") throw new Error(`not signed in: ${tagOf(o)}`)
  return o.session.token
}
const rows = (query: string) => SqlClient.SqlClient.use((sql) => sql.unsafe<Record<string, unknown>>(query))

describe("going to the provider", () => {
  test("asks for a code with PKCE, a state and a nonce, and comes back here", () =>
    Effect.gen(function* () {
      const start = yield* sso((s) => s.begin({ _tag: "SignIn", to: null }, null))
      const url = start.redirect
      expect(`${url.origin}${url.pathname}`).toBe(`${issuer.url}/authorize`)
      const params = Object.fromEntries(url.searchParams)
      expect(params).toMatchObject({
        response_type: "code",
        client_id: issuer.clientId,
        redirect_uri: new URL("/auth/sso", publicOrigin).href,
        scope: "openid",
        code_challenge_method: "S256",
      })
      for (const name of ["state", "nonce", "code_challenge"]) expect(params[name]).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(params.state).not.toBe(params.nonce)
      // What the browser keeps is sealed: none of it can be read from the cookie.
      const sealed = Buffer.from(Redacted.value(start.cookie), "base64url").toString("latin1")
      for (const secret of [params.state, params.nonce]) expect(sealed).not.toContain(secret)
      expect(start.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60_000)
      expect(start.expiresAt - Date.now()).toBeGreaterThan(9 * 60_000)
    }))

  test("is refused when the provider's discovery document names another issuer", () =>
    Effect.gen(function* () {
      issuer.spoil = { discoveredIssuer: "https://elsewhere.example" }
      expect(yield* outcome(sso((s) => s.begin({ _tag: "SignIn", to: null }, null)))).toBe("SsoUnavailable")
    }))
})

describe("signing in", () => {
  test("opens a single sign-on session for the account the identity is linked to", () =>
    Effect.gen(function* () {
      const password = yield* join("root", "admin")
      // Linking needs an SSO session for an admin; the owner's command is not one, so a learner shows it.
      const ada = yield* join("ada")
      expect(tagOf(yield* linkTo(ada, "ada-at-the-provider"))).toBe("Linked")
      const result = yield* signInAs("ada-at-the-provider")
      expect(result).toMatchObject({ _tag: "SignedIn", to: "/courses/rust" })
      const a = yield* account(tokenFrom(result))
      expect([a.principal.username, a.principal.method]).toEqual(["ada", "oidc"])
      expect(yield* outcome(asAdmin(password))).toBe("Forbidden")
    }))

  test("of an admin gives admin work, where a password session does not", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("admin"))
      const joined = yield* visit(
        {
          _tag: "Join",
          purpose: "invite",
          token: tokenOf(link),
          username: Username.make("eve"),
          displayName: DisplayName.make("Eve"),
        },
        "eve-sub",
      )
      expect(yield* outcome(asAdmin(tokenFrom(joined)))).toBe("ok")
      expect(yield* outcome(asAdmin(tokenFrom(yield* signInAs("eve-sub"))))).toBe("ok")
    }))

  test("ends the session this browser had", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      const before = yield* session("ada")
      const result = yield* visit({ _tag: "SignIn", to: null }, "ada-sub", { session: before })
      expect(result._tag).toBe("SignedIn")
      expect(yield* alive(before)).toBe("Unauthenticated")
    }))

  test("with an identity no account has signs nobody in, and says only that it failed", () =>
    Effect.gen(function* () {
      yield* join("ada")
      // Same name, same email at the provider: still nobody.
      expect(tagOf(yield* signInAs("ada"))).toBe("Failed failed")
      expect(yield* rows("SELECT count(*) AS n FROM sessions WHERE method = 'oidc'")).toEqual([{ n: 0 }])
      expect(yield* rows("SELECT action, detail_json FROM audit_events WHERE action = 'sign-in-failed'")).toEqual([
        { action: "sign-in-failed", detail_json: '{"method":"oidc","reason":"identity"}' },
      ])
    }))

  test("is refused for a disabled account", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      yield* owner((o) => o.setDisabled("ada", true))
      expect(tagOf(yield* signInAs("ada-sub"))).toBe("Failed failed")
    }))
})

describe("what comes back is refused", () => {
  const spoiled: ReadonlyArray<readonly [string, Spoil, string]> = [
    ["from another issuer", { issuer: "https://elsewhere.example" }, "failed"],
    ["for another client", { audience: "someone-else" }, "failed"],
    ["for several clients without naming us as the party", { audience: ["umilka", "someone-else"] }, "failed"],
    ["for several clients, naming another party", { audience: ["umilka", "x"], azp: "x" }, "failed"],
    ["expired", { expiresIn: -120 }, "failed"],
    ["issued in the future", { issuedIn: 600 }, "failed"],
    ["for another visit", { nonce: "another" }, "failed"],
    ["signed with a key the provider does not publish", { foreignKey: true }, "failed"],
    ["not signed at all", { unsigned: true }, "failed"],
    ["when the token endpoint refuses", { tokenStatus: 400 }, "failed"],
    ["when the token endpoint is broken", { tokenStatus: 503 }, "unavailable"],
  ]
  for (const [what, spoil, problem] of spoiled) {
    test(`a token ${what}`, () =>
      Effect.gen(function* () {
        const ada = yield* join("ada")
        yield* linkTo(ada, "ada-sub")
        expect(tagOf(yield* signInAs("ada-sub", spoil))).toBe(`Failed ${problem}`)
        expect(yield* rows("SELECT count(*) AS n FROM sessions WHERE method = 'oidc'")).toEqual([{ n: 0 }])
      }))
  }
  test("a token for several clients, naming us as the party", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      expect(tagOf(yield* signInAs("ada-sub", { audience: ["umilka", "x"], azp: "umilka" }))).toBe("SignedIn")
    }))

  test("without the state cookie, with another one, a changed one, or one that is too old", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      const intent = { _tag: "SignIn", to: null } as const
      const other = yield* sso((s) => s.begin(intent, null))
      const changed = (s: SsoStart) => {
        const bytes = Buffer.from(Redacted.value(s.cookie), "base64url")
        bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1
        return Option.some(Redacted.make(bytes.toString("base64url")))
      }
      for (const cookie of [
        () => Option.none(),
        () => Option.some(other.cookie),
        changed,
        () => Option.some(Redacted.make("not base64 at all!")),
      ]) {
        expect(tagOf(yield* visit(intent, "ada-sub", { cookie }))).toMatch(/^Failed failed$/)
      }
      const start = yield* sso((s) => s.begin(intent, null))
      const { code, state } = issuer.authorize(start.redirect, "ada-sub")
      yield* TestClock.adjust("10 minutes")
      const late = yield* sso((s) => s.complete({ code, state, error: null }, Option.some(start.cookie), null, home))
      expect(tagOf(late)).toBe("Failed failed")
    }))

  test("a code used twice, a state that does not match, and a provider's own refusal", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      const start = yield* sso((s) => s.begin({ _tag: "SignIn", to: null }, null))
      const { code, state } = issuer.authorize(start.redirect, "ada-sub")
      const complete = (callback: { code: string | null; state: string | null; error: string | null }) =>
        sso((s) => s.complete(callback, Option.some(start.cookie), null, home))
      expect(tagOf(yield* complete({ code, state: "x".repeat(43), error: null }))).toBe("Failed failed")
      expect(tagOf(yield* complete({ code: null, state, error: "access_denied" }))).toBe("Failed failed")
      expect(tagOf(yield* complete({ code, state, error: null }))).toBe("SignedIn")
      expect(tagOf(yield* complete({ code, state, error: null }))).toBe("Failed failed")
    }))
})

describe("linking", () => {
  test("needs the account that began it, still signed in", () =>
    Effect.gen(function* () {
      expect(yield* outcome(sso((s) => s.begin({ _tag: "Link" }, null)))).toBe("Unauthenticated")
      const ada = yield* join("ada")
      const bob = yield* join("bob")
      const a = yield* account(ada)
      const start = yield* sso((s) => s.begin({ _tag: "Link" }, a))
      const { code, state } = issuer.authorize(start.redirect, "someone")
      const b = yield* account(bob)
      const result = yield* sso((s) => s.complete({ code, state, error: null }, Option.some(start.cookie), b, home))
      expect(tagOf(result)).toBe("Failed failed")
      expect(yield* rows("SELECT count(*) AS n FROM identities")).toEqual([{ n: 0 }])
    }))

  test("keeps an identity with one account, and twice is still once", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      const bob = yield* join("bob")
      expect(tagOf(yield* linkTo(ada, "shared"))).toBe("Linked")
      expect(tagOf(yield* linkTo(ada, "shared"))).toBe("Linked")
      expect(tagOf(yield* linkTo(bob, "shared"))).toBe("Failed identity-taken")
      expect(yield* sso((s) => Effect.flatMap(account(ada), s.identities))).toMatchObject([
        { issuer: issuer.url, subject: "shared" },
      ])
      expect(yield* rows("SELECT action FROM audit_events WHERE action = 'identity-linked'")).toHaveLength(1)
    }))

  test("by an admin needs a single sign-on session, when admins need one", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      expect(yield* outcome(sso((s) => Effect.flatMap(account(root), (a) => s.begin({ _tag: "Link" }, a))))).toBe(
        "Forbidden",
      )
    }))

  test(
    "by an admin with a password session, when admins need no single sign-on",
    () =>
      Effect.gen(function* () {
        const root = yield* join("root", "admin")
        expect(tagOf(yield* linkTo(root, "root-sub"))).toBe("Linked")
        // Signing in with the identity is what makes a single sign-on session, not linking it.
        expect((yield* account(root)).principal.method).toBe("password")
      }),
    { adminRequireSso: false },
  )
})

describe("joining with an invite", () => {
  const as = (username: string) => ({
    username: Username.make(username),
    displayName: DisplayName.make(username.toUpperCase()),
  })

  test("makes an account with no password, the link's role and a single sign-on session", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      const result = yield* visit({ _tag: "Join", purpose: "invite", token: tokenOf(link), ...as("ada") }, "ada-sub")
      const a = yield* account(tokenFrom(result))
      expect([a.principal.username, a.principal.method, a.principal.canAdmin(false)]).toEqual(["ada", "oidc", false])
      expect(yield* rows("SELECT password_hash FROM users WHERE username = 'ada'")).toEqual([{ password_hash: null }])
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* rows("SELECT action, detail_json FROM audit_events WHERE action = 'invite-accepted'")).toEqual([
        { action: "invite-accepted", detail_json: '{"method":"oidc"}' },
      ])
    }))

  test("checks the link and the name before going to the provider", () =>
    Effect.gen(function* () {
      yield* join("ada")
      const link = yield* owner((o) => o.invite("user"))
      const begin = (intent: SsoIntent) => outcome(sso((s) => s.begin(intent, null)))
      expect(yield* begin({ _tag: "Join", purpose: "invite", token: Redacted.make("nonsense"), ...as("bob") })).toBe(
        "LinkInvalid",
      )
      expect(yield* begin({ _tag: "Join", purpose: "setup", token: tokenOf(link), ...as("bob") })).toBe("LinkInvalid")
      expect(yield* begin({ _tag: "Join", purpose: "invite", token: tokenOf(link), ...as("ada") })).toBe(
        "UsernameTaken",
      )
    }))

  test("says what went wrong on the link's own page, and leaves the link usable", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      yield* linkTo(ada, "ada-sub")
      const link = yield* owner((o) => o.invite("user"))
      const intent = { _tag: "Join", purpose: "invite", token: tokenOf(link), ...as("bob") } as const
      const taken = yield* visit(intent, "ada-sub")
      expect(taken).toMatchObject({ _tag: "JoinFailed", purpose: "invite", problem: "identity-taken" })
      if (taken._tag === "JoinFailed") expect(Redacted.value(taken.token)).toBe(Redacted.value(tokenOf(link)))
      // Two visits begun with the link: the first to come back uses it.
      const first = yield* sso((s) => s.begin(intent, null))
      const second = yield* sso((s) => s.begin({ ...intent, ...as("carl") }, null))
      const back = (start: SsoStart, subject: string) => {
        const { code, state } = issuer.authorize(start.redirect, subject)
        return sso((s) => s.complete({ code, state, error: null }, Option.some(start.cookie), null, home))
      }
      expect(tagOf(yield* back(first, "bob-sub"))).toBe("SignedIn")
      expect(tagOf(yield* back(second, "carl-sub"))).toBe("JoinFailed link-invalid")
      expect(yield* outcome(sso((s) => s.begin(intent, null)))).toBe("LinkInvalid")
    }))

  test("with the setup link makes the first admin, who can do admin work at once", () =>
    Effect.gen(function* () {
      const { Accounts } = yield* Effect.promise(() => import("@workspace/app"))
      const setup = Option.getOrThrow(yield* Accounts.use((s) => s.bootstrap))
      const result = yield* visit({ _tag: "Join", purpose: "setup", token: tokenOf(setup), ...as("root") }, "root-sub")
      expect(yield* outcome(asAdmin(tokenFrom(result)))).toBe("ok")
    }))
})

describe("unlinking", () => {
  test("keeps the last way in", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      const joined = yield* visit(
        {
          _tag: "Join",
          purpose: "invite",
          token: tokenOf(link),
          username: Username.make("ada"),
          displayName: DisplayName.make("Ada"),
        },
        "first",
      )
      const token = tokenFrom(joined)
      const first = { issuer: issuer.url, subject: "first" }
      const unlink = (identity: typeof first) =>
        outcome(sso((s) => Effect.flatMap(account(token), (a) => s.unlink(a, identity, home))))
      expect(yield* unlink(first)).toBe("LastWayIn")
      yield* linkTo(token, "second")
      expect(yield* unlink(first)).toBe("ok")
      expect(yield* unlink(first)).toBe("NotFound")
      expect(yield* unlink({ issuer: issuer.url, subject: "second" })).toBe("LastWayIn")
    }))

  test("by an admin needs a single sign-on session, when admins need one", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      const a = yield* account(root)
      expect(yield* outcome(sso((s) => s.unlink(a, { issuer: issuer.url, subject: "x" }, home)))).toBe("Forbidden")
    }))
})
