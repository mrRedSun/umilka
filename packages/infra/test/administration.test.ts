/** The admin pages' service: what the owner's command does, for an admin, written down with who did it. */
import { describe, expect, it } from "@effect/vitest"
import { Accounts, Auth } from "@workspace/app"
import type { UserId } from "@workspace/domain"
import { Effect, type Layer, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import {
  accept,
  admin,
  alive,
  from,
  home,
  join,
  makeAccounts,
  outcome,
  password,
  secret,
  session,
  signIn,
  tokenOf,
  withTotp,
} from "./accounts-support.ts"

type World = Layer.Success<ReturnType<typeof makeAccounts>>
const start = Date.UTC(2026, 11, 23, 12)
/** Admins here do not need single sign-on: that rule is Auth's, and auth.test.ts tries it. */
const test = (name: string, run: () => Effect.Effect<unknown, unknown, World>) =>
  it.effect(name, () =>
    Effect.andThen(TestClock.setTime(start), run()).pipe(Effect.provide(makeAccounts({ adminRequireSso: false }))),
  )

const office = from("203.0.113.9")
const asAdmin = (token: Redacted.Redacted<string>) => Auth.use((auth) => auth.authorize(Option.some(token), "admin"))
const idOf = (username: string) =>
  SqlClient.SqlClient.use((sql) =>
    Effect.map(
      sql<{ readonly id: UserId }>`SELECT id FROM users WHERE username = ${username}`,
      ([row]) => row?.id ?? ("" as UserId),
    ),
  )
const audited = SqlClient.SqlClient.use((sql) =>
  Effect.map(
    sql<{ action: string; actor: string | null; subject: string | null; network: string; detail_json: string }>`
      SELECT a.action, u.username AS actor, s.username AS subject, a.network, a.detail_json
      FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN users s ON s.id = a.subject_id
      ORDER BY a.id`,
    (rows) => rows.map((r) => `${r.action} by ${r.actor} of ${r.subject} ${r.network} ${r.detail_json}`),
  ),
)

describe("the list of accounts", () => {
  test("has every account, the oldest first, and says which is the admin's own", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      yield* TestClock.adjust("1 minute")
      const ada = yield* join("ada")
      yield* withTotp(ada)
      yield* TestClock.adjust("1 minute")
      yield* join("bob")
      const bob = yield* idOf("bob")
      const a = yield* asAdmin(root)
      yield* admin((s) => s.setDisabled(a, bob, true, office))
      const listed = yield* admin((s) => s.accounts(a))
      expect(
        listed.map(({ username, role, disabled, totp, you }) => ({ username, role, disabled, totp, you })),
      ).toEqual([
        { username: "root", role: "admin", disabled: false, totp: false, you: true },
        { username: "ada", role: "user", disabled: false, totp: true, you: false },
        { username: "bob", role: "user", disabled: true, totp: false, you: false },
      ])
      expect(listed.map(({ createdAt }) => createdAt)).toEqual([start, start + 60_000, start + 120_000])
      expect(listed[1]?.displayName).toBe("ADA")
    }))
})

describe("invites", () => {
  test("give the role they were made with, and say who made them", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      const a = yield* asAdmin(root)
      const forUser = yield* admin((s) => s.createInvite(a, "user", office))
      const forAdmin = yield* admin((s) => s.createInvite(a, "admin", office))
      expect(Redacted.value(forUser).pathname).toBe("/invite")
      expect(Redacted.value(forUser).hash).toMatch(/^#[A-Za-z0-9_-]{43}$/)
      // Invites are for different people: one does not end another.
      const { token: ada } = yield* accept(forUser, "ada")
      const { token: eve } = yield* accept(forAdmin, "eve")
      expect(yield* outcome(asAdmin(ada))).toBe("Forbidden")
      expect(yield* outcome(asAdmin(eve))).toBe("ok")
      const sql = yield* SqlClient.SqlClient
      const made = yield* sql<{ n: number }>`
        SELECT count(*) AS n FROM one_time_links l JOIN users u ON u.id = l.created_by WHERE u.username = 'root'`
      expect(made).toEqual([{ n: 2 }])
      expect((yield* audited).filter((line) => line.startsWith("invite-created by root"))).toEqual([
        'invite-created by root of null 203.0.113.0/24 {"role":"user"}',
        'invite-created by root of null 203.0.113.0/24 {"role":"admin"}',
      ])
    }))
})

describe("reset links", () => {
  test("set a new password once, and a newer one ends the one before", () =>
    Effect.gen(function* () {
      const a = yield* asAdmin(yield* join("root", "admin"))
      const ada = yield* join("ada")
      const id = yield* idOf("ada")
      const first = yield* admin((s) => s.createReset(a, id, office))
      const second = yield* admin((s) => s.createReset(a, id, office))
      expect(Redacted.value(second).pathname).toBe("/reset")
      // Until the link is used, the account goes on as it was.
      expect(yield* alive(ada)).toBe("ok")
      const { inspectLink, resetPassword } = yield* Accounts
      expect(yield* outcome(inspectLink(tokenOf(first), "reset"))).toBe("LinkInvalid")
      expect(yield* inspectLink(tokenOf(second), "reset")).toEqual({ username: "ada" })
      const next = "a new and longer one"
      const result = yield* resetPassword({ token: tokenOf(second), password: secret(next) }, home)
      expect(result._tag).toBe("SignedIn")
      expect(yield* alive(ada)).toBe("Unauthenticated")
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* outcome(session("ada", { password: next }))).toBe("ok")
      expect((yield* audited).filter((line) => line.startsWith("reset-created"))).toEqual([
        "reset-created by root of ada 203.0.113.0/24 {}",
        "reset-created by root of ada 203.0.113.0/24 {}",
      ])
    }))

  test("are not for the admin's own account, nor for one that does not exist", () =>
    Effect.gen(function* () {
      const a = yield* asAdmin(yield* join("root", "admin"))
      expect(yield* outcome(admin((s) => s.createReset(a, a.userId, office)))).toBe("OwnAccount")
      const nobody = "01ARZ3NDEKTSV4RRFFQ69G5FAV" as UserId
      expect(yield* outcome(admin((s) => s.createReset(a, nobody, office)))).toBe("NotFound")
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT * FROM one_time_links WHERE purpose = 'reset'`).toEqual([])
    }))
})

describe("disabling", () => {
  test("ends every session at once, refuses the password, and enabling lets it sign in again", () =>
    Effect.gen(function* () {
      const a = yield* asAdmin(yield* join("root", "admin"))
      const ada = yield* join("ada")
      const elsewhere = yield* session("ada", { client: from("192.0.2.1") })
      const id = yield* idOf("ada")
      yield* admin((s) => s.setDisabled(a, id, true, office))
      expect([yield* alive(ada), yield* alive(elsewhere)]).toEqual(["Unauthenticated", "Unauthenticated"])
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      yield* admin((s) => s.setDisabled(a, id, false, office))
      expect(yield* outcome(session("ada", { password }))).toBe("ok")
      expect((yield* audited).filter((line) => line.startsWith("user-"))).toEqual([
        'user-disabled by root of ada 203.0.113.0/24 {"sessions":"all"}',
        "user-enabled by root of ada 203.0.113.0/24 {}",
      ])
    }))

  test("is not for the admin's own account, nor for one that does not exist", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      const a = yield* asAdmin(root)
      expect(yield* outcome(admin((s) => s.setDisabled(a, a.userId, true, office)))).toBe("OwnAccount")
      expect(yield* alive(root)).toBe("ok")
      const nobody = "01ARZ3NDEKTSV4RRFFQ69G5FAV" as UserId
      expect(yield* outcome(admin((s) => s.setDisabled(a, nobody, true, office)))).toBe("NotFound")
    }))

  test("of the other admin leaves the setup closed", () =>
    Effect.gen(function* () {
      const a = yield* asAdmin(yield* join("root", "admin"))
      yield* join("eve", "admin")
      const eve = yield* idOf("eve")
      yield* admin((s) => s.setDisabled(a, eve, true, office))
      expect(yield* Accounts.use((s) => s.bootstrap)).toEqual(Option.none())
    }))
})

describe("the account overview", () => {
  test("says whether the account is an admin's", () =>
    Effect.gen(function* () {
      const root = yield* join("root", "admin")
      const ada = yield* join("ada")
      const overview = (token: Redacted.Redacted<string>) =>
        Effect.flatMap(
          Auth.use((auth) => auth.authorize(Option.some(token), "account")),
          (a) => Accounts.use((s) => s.overview(a, token)),
        )
      expect((yield* overview(root)).admin).toBe(true)
      expect((yield* overview(ada)).admin).toBe(false)
    }))
})
