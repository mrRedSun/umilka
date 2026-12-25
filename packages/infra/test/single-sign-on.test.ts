/** Single sign-on past the protocol (oidc.test.ts): who gets a session, an account or a link, and who does not. */
import { describe, expect, it } from "@effect/vitest"
import {
  Administration,
  Auth,
  type Client,
  IdentityProvider,
  type SignOnIntent,
  type SignOnProof,
  SignOnRefused,
  SingleSignOn,
  ticketMinutes,
} from "@workspace/app"
import { DisplayName, type Role, Username } from "@workspace/domain"
import { Effect, Layer, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import {
  accept,
  accounts,
  alive,
  from,
  home,
  join,
  makeAccounts,
  outcome,
  own,
  owner,
  provider,
  secret,
  session,
  signIn,
  tokenOf,
  withTotp,
} from "./accounts-support.ts"

/** Says who came by what is in the address, and takes nothing but its own visit's proof. */
let proofs: Array<SignOnProof> = []
let finished = 0
const Pretend = Layer.succeed(IdentityProvider, {
  id: provider,
  begin: (proof) =>
    Effect.sync(() => {
      proofs.push(proof)
      return new URL(`${provider}authorize?state=${proof.state}`)
    }),
  finish: (query, proof) => {
    finished++
    const [subject] = new URLSearchParams(Redacted.value(query)).getAll("code")
    const known = proofs.find(({ state }) => state === proof.state)
    const same = known?.nonce === proof.nonce && Redacted.value(known.verifier) === Redacted.value(proof.verifier)
    return subject === undefined || !same
      ? Effect.fail(new SignOnRefused({ cancelled: false }))
      : Effect.succeed({ provider, subject })
  },
})

type World = Layer.Success<ReturnType<typeof makeAccounts>>
const start = Date.UTC(2026, 11, 23, 12)
const testWith =
  (options: Parameters<typeof makeAccounts>[0]) => (name: string, run: () => Effect.Effect<unknown, unknown, World>) =>
    it.effect(name, () => {
      proofs = []
      finished = 0
      return Effect.andThen(TestClock.setTime(start), run()).pipe(
        Effect.provide(makeAccounts({ identityProvider: Pretend, ...options })),
      )
    })
const test = testWith({})
const strict = testWith({ adminRequireSso: true })

const sso = <A, E, R>(f: (s: SingleSignOn["Service"]) => Effect.Effect<A, E, R>) => SingleSignOn.use(f)
const accountOf = (client: Client) =>
  Effect.map(Effect.option(Auth.use((auth) => auth.authorize(client.session, "account"))), Option.getOrNull)

const leave = (intent: SignOnIntent, client = home) =>
  Effect.gen(function* () {
    const account = yield* accountOf(client)
    const { redirect, ticket } = yield* sso((s) => s.begin(intent, account, client))
    return { ticket, state: redirect.searchParams.get("state") ?? "" }
  })
const back = (
  { ticket, state }: { readonly ticket: Redacted.Redacted<string>; readonly state: string },
  subject: string,
  client = home,
) =>
  Effect.gen(function* () {
    const account = yield* accountOf(client)
    return yield* sso((s) =>
      s.complete(secret(`?code=${subject}&state=${state}`), Option.some(ticket), account, client),
    )
  })
/** The whole trip: the token of the session, or `Linked`. */
const trip = (intent: SignOnIntent, subject: string, client = home) =>
  Effect.gen(function* () {
    const result = yield* back(yield* leave(intent, client), subject, client)
    return result._tag === "SignedIn" ? result.session.token : result._tag
  })
/** What went wrong, in the word the page gets. */
const problem = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.match(run, {
    onSuccess: () => "ok",
    onFailure: (error) => {
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: every error of these services has a tag, which a type parameter cannot say
      const { _tag, problem } = error as { _tag: string; problem?: string }
      return problem ?? _tag
    },
  })
const signOn: SignOnIntent = { _tag: "SignIn", to: "/" }
const link: SignOnIntent = { _tag: "Link" }
const newcomer = (
  url: Redacted.Redacted<URL>,
  username: string,
  purpose: "invite" | "setup" = "invite",
): SignOnIntent => ({
  ...{ _tag: "CreateAccount", token: tokenOf(url), purpose },
  ...{ username: Username.make(username), displayName: DisplayName.make(username) },
})
const joinWithSso = (username: string, subject: string, role: Role = "user") =>
  Effect.gen(function* () {
    const url = yield* owner((o) => o.invite(role))
    const token = yield* trip(newcomer(url, username), subject)
    if (token === "Linked") return yield* Effect.die("linked")
    return token
  })
const withSession = (token: Redacted.Redacted<string>) => from("198.51.100.7", token)
const can = (token: Redacted.Redacted<string>, capability: "admin" | "learn") =>
  outcome(Auth.use((auth) => auth.authorize(Option.some(token), capability)))
const audited = SqlClient.SqlClient.use((sql) =>
  Effect.map(
    sql<{ action: string; detail_json: string }>`SELECT action, detail_json FROM audit_events ORDER BY id`,
    (rows) => rows.map(({ action, detail_json }) => `${action} ${detail_json}`),
  ),
)
const count = (table: string) =>
  SqlClient.SqlClient.use((sql) => Effect.map(sql`SELECT * FROM ${sql(table)}`, ({ length }) => length))

describe("the ticket", () => {
  test("works for ten minutes, only as it was, and only with its own state", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      const before = finished
      const visit = yield* leave(signOn)
      const other = yield* leave(signOn)
      const changed = Redacted.value(visit.ticket).replace(/^./, (c) => (c === "A" ? "B" : "A"))
      for (const wrong of [
        { ...visit, state: other.state },
        { ...visit, state: "" },
        { ...visit, state: `${visit.state}&state=${visit.state}` },
        { ...visit, ticket: secret(changed) },
        { ...visit, ticket: secret("") },
        { ...visit, ticket: secret("%%%") },
        { ...visit, ticket: secret("A".repeat(5_000)) },
      ]) {
        expect(yield* problem(back(wrong, "ada-at-sso"))).toBe("stale")
      }
      const none = sso((s) => s.complete(secret(`?code=x&state=${visit.state}`), Option.none(), null, home))
      expect(yield* problem(none)).toBe("stale")
      yield* TestClock.adjust(`${ticketMinutes} minutes`)
      expect(yield* problem(back(visit, "ada-at-sso"))).toBe("stale")
      // None of them got as far as the provider.
      expect(finished).toBe(before)
      expect(yield* problem(back(yield* leave(signOn), "ada-at-sso"))).toBe("ok")
    }))

  test("shows nothing of what is in it", () =>
    Effect.gen(function* () {
      const url = yield* owner((o) => o.invite("user"))
      const { ticket, state } = yield* leave(newcomer(url, "ada"))
      const text = Buffer.from(Redacted.value(ticket), "base64url").toString("latin1")
      for (const hidden of [state, Redacted.value(tokenOf(url)), "CreateAccount", "ada"]) {
        expect(text).not.toContain(hidden)
      }
    }))
})

describe("signing in", () => {
  test("opens a single sign-on session, and ends the one the browser had", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      const old = yield* join("bob")
      const client = withSession(old)
      const result = yield* back(yield* leave({ _tag: "SignIn", to: "/credits" }, client), "ada-at-sso", client)
      if (result._tag !== "SignedIn") return yield* Effect.die("not signed in")
      expect(result.to).toBe("/credits")
      expect((yield* own(result.session.token)).principal).toMatchObject({ username: "ada", method: "oidc" })
      expect(yield* alive(old)).toBe("Unauthenticated")
      expect((yield* audited).at(-1)).toBe('sign-in {"method":"oidc"}')
    }))

  test("is refused for somebody nobody knows and for a disabled account, in the same words", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      // The same name at the provider means nothing.
      expect(yield* problem(trip(signOn, "ada"))).toBe("refused")
      yield* owner((o) => o.setDisabled("ada", true))
      expect(yield* problem(trip(signOn, "ada-at-sso"))).toBe("refused")
      expect(yield* count("users")).toBe(1)
      expect(yield* count("sessions")).toBe(0)
      expect((yield* audited).at(-1)).toBe('sign-in-failed {"method":"oidc","reason":"identity"}')
    }))

  test("needs no code from an authenticator here: that is the provider's to ask", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      expect(yield* trip(link, "ada-at-sso", withSession(token))).toBe("Linked")
      yield* withTotp(token)
      expect((yield* signIn("ada"))._tag).toBe("TotpRequired")
      expect(yield* problem(trip(signOn, "ada-at-sso"))).toBe("ok")
    }))

  test("is limited by network", () =>
    Effect.gen(function* () {
      for (let i = 0; i < 30; i++) yield* leave(signOn)
      expect(yield* outcome(leave(signOn))).toBe("RateLimited")
      expect(yield* outcome(leave(signOn, from("203.0.113.9")))).toBe("ok")
    }))
})

describe("an identity", () => {
  test("is its provider's: the same subject at another one is somebody else", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* join("ada")
      yield* sql`
        INSERT INTO identities (provider, subject, user_id, created_at)
        SELECT 'https://old.example.org/', 'number-1', id, 0 FROM users`
      expect(yield* problem(trip(signOn, "number-1"))).toBe("refused")
    }))
})

describe("an account made with single sign-on", () => {
  test("uses its link once, and has no password", () =>
    Effect.gen(function* () {
      const url = yield* owner((o) => o.invite("user"))
      const [one, two] = [yield* leave(newcomer(url, "ada")), yield* leave(newcomer(url, "eve"))]
      expect(yield* problem(back(one, "ada-at-sso"))).toBe("ok")
      expect(yield* problem(back(two, "eve-at-sso"))).toBe("link-invalid")
      expect(yield* outcome(leave(newcomer(url, "eve")))).toBe("LinkInvalid")
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* count("users")).toBe(1)
    }))

  test("leaves the link as it was when the name or the identity is taken", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      const url = yield* owner((o) => o.invite("user"))
      expect(yield* outcome(leave(newcomer(url, "ada")))).toBe("UsernameTaken")
      const late = yield* leave(newcomer(url, "bob"))
      yield* join("bob")
      expect(yield* problem(back(late, "bob-at-sso"))).toBe("username-taken")
      expect(yield* problem(trip(newcomer(url, "ada-again"), "ada-at-sso"))).toBe("identity-taken")
      expect(yield* count("users")).toBe(2)
      expect(yield* problem(trip(newcomer(url, "carol"), "carol-at-sso"))).toBe("ok")
    }))

  strict("is the only way to make an admin where admin work needs it", () =>
    Effect.gen(function* () {
      const setup = Option.getOrThrow(yield* accounts((a) => a.bootstrap))
      const look = (url: Redacted.Redacted<URL>, purpose: "invite" | "setup") =>
        Effect.map(
          accounts((a) => a.inspectLink(tokenOf(url), purpose)),
          ({ password }) => password,
        )
      expect(yield* look(setup, "setup")).toBe(false)
      expect(yield* outcome(accept(setup, "root", { purpose: "setup" }))).toBe("Forbidden")
      const token = yield* trip(newcomer(setup, "root", "setup"), "root-at-sso")
      if (token === "Linked") return yield* Effect.die("linked")
      expect(yield* can(token, "admin")).toBe("ok")
      const invite = yield* owner((o) => o.invite("admin"))
      expect(yield* look(invite, "invite")).toBe(false)
      expect(yield* outcome(accept(invite, "second"))).toBe("Forbidden")
      const learner = yield* owner((o) => o.invite("user"))
      expect(yield* look(learner, "invite")).toBe(true)
      expect(yield* outcome(accept(learner, "learner"))).toBe("ok")
    }),
  )
})

describe("linking", () => {
  test("adds an identity to the account that asked, and does not change its session", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      expect(yield* trip(link, "ada-at-sso", withSession(token))).toBe("Linked")
      expect((yield* own(token)).principal.method).toBe("password")
      const a = yield* own(token)
      expect(yield* sso((s) => s.identities(a))).toEqual([
        { provider, subject: "ada-at-sso", createdAt: start, current: true },
      ])
      expect(yield* trip(link, "ada-at-sso", withSession(token))).toBe("Linked")
      expect(yield* problem(trip(link, "another", withSession(token)))).toBe("already-linked")
      expect(yield* problem(trip(signOn, "ada-at-sso"))).toBe("ok")
    }))

  test("never takes an identity from another account", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      const eve = yield* join("eve")
      expect(yield* problem(trip(link, "ada-at-sso", withSession(eve)))).toBe("identity-taken")
      const back = yield* trip(signOn, "ada-at-sso")
      if (back === "Linked") return yield* Effect.die("linked")
      expect((yield* own(back)).principal.username).toBe("ada")
    }))

  test("ends with the session that asked: not for another account, another session or nobody", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      const visit = yield* leave(link, withSession(ada))
      expect(yield* problem(back(visit, "x", home))).toBe("signed-out")
      expect(yield* problem(back(visit, "x", withSession(yield* join("eve"))))).toBe("signed-out")
      expect(yield* problem(back(visit, "x", withSession(yield* session("ada"))))).toBe("signed-out")
      yield* accounts((a) => a.signOut(ada, home))
      expect(yield* problem(back(visit, "x", withSession(ada)))).toBe("signed-out")
      expect(yield* outcome(leave(link, home))).toBe("Forbidden")
      expect(yield* count("identities")).toBe(0)
    }))

  test("needs the session to be there still when the identity is written", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      const { ticket, state } = yield* leave(link, withSession(ada))
      // Signed out in another tab, after this request was let in.
      const letIn = yield* accountOf(withSession(ada))
      yield* accounts((a) => a.signOut(ada, home))
      const query = secret(`?code=ada-at-sso&state=${state}`)
      const late = sso((s) => s.complete(query, Option.some(ticket), letIn, withSession(ada)))
      expect(yield* problem(late)).toBe("signed-out")
      expect(yield* count("identities")).toBe(0)
    }))

  strict("is not a way for an admin with a password session to become an SSO admin", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const token = yield* join("ada")
      const visit = yield* leave(link, withSession(token))
      yield* sql`UPDATE users SET role = 'admin' WHERE username = 'ada'`
      expect(yield* outcome(leave(link, withSession(token)))).toBe("Forbidden")
      expect(yield* problem(back(visit, "ada-at-sso", withSession(token)))).toBe("needs-sso")
      expect(yield* can(token, "admin")).toBe("Forbidden")
      expect(yield* count("identities")).toBe(0)
    }),
  )
})

describe("unlinking", () => {
  const unlink = (token: Redacted.Redacted<string>, subject: string, from = provider) =>
    Effect.gen(function* () {
      const a = yield* own(token)
      yield* sso((s) => s.unlink(a, { provider: from, subject }, token, withSession(token)))
    })

  test("takes the identity away, and the other sessions that began with it", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      yield* trip(link, "ada-at-sso", withSession(token))
      const other = yield* trip(signOn, "ada-at-sso", from("203.0.113.9"))
      if (other === "Linked") return yield* Effect.die("linked")
      expect(yield* outcome(unlink(token, "somebody-else"))).toBe("NotFound")
      yield* unlink(token, "ada-at-sso")
      expect(yield* alive(token)).toBe("ok")
      expect(yield* alive(other)).toBe("Unauthenticated")
      expect(yield* problem(trip(signOn, "ada-at-sso"))).toBe("refused")
      expect((yield* audited).filter((line) => line.startsWith("identity"))).toEqual([
        "identity-linked {}",
        'identity-unlinked {"sessions":"others"}',
      ])
    }))

  strict("is not for an admin with a password session", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const token = yield* join("ada")
      yield* trip(link, "ada-at-sso", withSession(token))
      yield* sql`UPDATE users SET role = 'admin' WHERE username = 'ada'`
      expect(yield* outcome(unlink(token, "ada-at-sso"))).toBe("Forbidden")
      expect(yield* count("identities")).toBe(1)
    }),
  )

  test("never touches another account's identity", () =>
    Effect.gen(function* () {
      yield* joinWithSso("ada", "ada-at-sso")
      expect(yield* outcome(unlink(yield* join("eve"), "ada-at-sso"))).toBe("NotFound")
      expect(yield* count("identities")).toBe(1)
    }))

  const keepsLast = (name: string, password: boolean, options: Parameters<typeof makeAccounts>[0]) =>
    testWith(options)(name, () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const token = yield* joinWithSso("ada", "ada-at-sso")
        if (password) yield* sql`UPDATE users SET password_hash = 'set'`
        // Of a provider that was configured before: it signs nobody in, so it is no way in and may go.
        yield* sql`
          INSERT INTO identities (provider, subject, user_id, created_at)
          SELECT 'https://old.example.org/', 'old', id, 0 FROM users`
        const refused = yield* Effect.flip(unlink(token, "ada-at-sso"))
        expect(refused).toMatchObject({ _tag: "StillNeeded", by: "account" })
        yield* unlink(token, "old", "https://old.example.org/")
        expect(yield* count("identities")).toBe(1)
      }),
    )
  keepsLast("keeps the last way in of an account without a password", false, {})
  keepsLast("keeps it where passwords sign nobody in", true, { passwordLogin: false })

  strict("keeps the last admin who can do admin work", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const ada = yield* joinWithSso("ada", "ada-at-sso", "admin")
      yield* sql`UPDATE users SET password_hash = 'set'`
      const byTheSite = { _tag: "StillNeeded", by: "site" }
      expect(yield* Effect.flip(unlink(ada, "ada-at-sso"))).toMatchObject(byTheSite)
      // An admin without an identity is no help, and neither is a disabled one.
      yield* join("bob")
      yield* sql`UPDATE users SET role = 'admin' WHERE username = 'bob'`
      yield* joinWithSso("carol", "carol-at-sso", "admin")
      yield* owner((o) => o.setDisabled("carol", true))
      expect(yield* Effect.flip(unlink(ada, "ada-at-sso"))).toMatchObject(byTheSite)
      yield* owner((o) => o.setDisabled("carol", false))
      expect(yield* outcome(unlink(ada, "ada-at-sso"))).toBe("ok")
    }),
  )
})

describe("where nobody signs in with a password", () => {
  testWith({ passwordLogin: false, adminRequireSso: true })("nothing about passwords works", () =>
    Effect.gen(function* () {
      const url = yield* owner((o) => o.invite("user"))
      expect(yield* outcome(accept(url, "ada"))).toBe("NotFound")
      expect((yield* accounts((a) => a.inspectLink(tokenOf(url), "invite"))).password).toBe(false)
      const token = yield* trip(newcomer(url, "ada"), "ada-at-sso")
      if (token === "Linked") return yield* Effect.die("linked")
      expect(yield* outcome(signIn("ada"))).toBe("NotFound")
      const reset = yield* owner((o) => o.reset("ada"))
      expect(yield* outcome(accounts((a) => a.inspectLink(tokenOf(reset), "reset")))).toBe("LinkInvalid")
      const input = { token: tokenOf(reset), password: secret("a new password") }
      expect(yield* outcome(accounts((a) => a.resetPassword(input, home)))).toBe("NotFound")
      const admin = yield* joinWithSso("root", "root-at-sso", "admin")
      const byAdmin = yield* Auth.use((auth) => auth.authorize(Option.some(admin), "admin"))
      const a = yield* own(token)
      expect(yield* outcome(Administration.use((s) => s.createReset(byAdmin, a.userId, home)))).toBe("NotFound")
      const change = { current: secret("x"), next: secret("a new password") }
      expect(yield* outcome(accounts((s) => s.changePassword(a, change, token, home)))).toBe("NotFound")
      expect((yield* accounts((s) => s.overview(a, token))).password).toBe(false)
    }),
  )
})
