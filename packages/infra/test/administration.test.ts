/** What admins may do to accounts. Who counts as an admin is in auth.test.ts. */
import { describe, expect, it } from "@effect/vitest"
import { Administration, type AuditAction, Auth, type Authorized, pageSize } from "@workspace/app"
import { Digest, type Role, UserId } from "@workspace/domain"
import { Effect, type Layer, Option, Redacted } from "effect"
import { SqlClient, type Statement } from "effect/sql"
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
  owner,
  provider,
  secret,
  signIn,
  tokenOf,
  withTotp,
} from "./accounts-support.ts"

type World = Layer.Success<ReturnType<typeof makeAccounts>>
const start = Date.UTC(2026, 11, 23, 12)
const testWith =
  (options: Parameters<typeof makeAccounts>[0]) => (name: string, run: () => Effect.Effect<unknown, unknown, World>) =>
    it.effect(name, () => Effect.andThen(TestClock.setTime(start), run()).pipe(Effect.provide(makeAccounts(options))))
const test = testWith({})

const admin = <A, E, R>(f: (s: Administration["Service"]) => Effect.Effect<A, E, R>) => Administration.use(f)
const asAdmin = (token: Redacted.Redacted<string>) => Auth.use((auth) => auth.authorize(Option.some(token), "admin"))
const root = Effect.flatMap(join("root", "admin"), asAdmin)
const idOf = (username: string) =>
  SqlClient.SqlClient.use((sql) =>
    Effect.map(sql<{ id: string }>`SELECT id FROM users WHERE username = ${username}`, ([row]) =>
      UserId.make(row?.id ?? ""),
    ),
  )
const nobody = UserId.make("0".repeat(26))

const signInAs = (username: string) =>
  Effect.flatMap(signIn(username), (result) =>
    result._tag === "SignedIn" ? Effect.succeed(result.session.token) : Effect.die("a code was asked for"),
  )

describe("invites", () => {
  test("carry a role, are listed until they are used, revoked or too old, and work once", () =>
    Effect.gen(function* () {
      const a = yield* root
      const user = yield* admin((s) => s.createInvite(a, "user", home))
      yield* TestClock.adjust("1 minute")
      const other = yield* admin((s) => s.createInvite(a, "admin", home))
      yield* TestClock.adjust("1 minute")
      yield* owner((o) => o.invite("user"))
      const listed = yield* admin((s) => s.invites(a))
      expect(listed.map(({ role, createdBy }) => [role, createdBy])).toEqual([
        ["user", null],
        ["admin", "root"],
        ["user", "root"],
      ])
      // What the page gets opens nothing.
      expect(JSON.stringify(listed)).not.toContain(Redacted.value(tokenOf(user)))
      const [, second] = listed
      if (second === undefined) return yield* Effect.die("no invite")
      expect(
        yield* outcome(accept(secret(new URL(`https://learn.example.org/invite#${second.id.slice(0, 64)}`)), "eve")),
      ).toBe("LinkInvalid")

      yield* admin((s) => s.revokeInvite(a, second.id, home))
      expect(yield* outcome(accept(other, "eve"))).toBe("LinkInvalid")
      expect(yield* outcome(admin((s) => s.revokeInvite(a, second.id, home)))).toBe("NotFound")
      expect(yield* outcome(accept(user, "ada"))).toBe("ok")
      expect(yield* outcome(admin((s) => s.revokeInvite(a, Digest.make("0".repeat(64)), home)))).toBe("NotFound")
      expect(yield* admin((s) => s.invites(a))).toHaveLength(1)
      yield* TestClock.adjust("7 days")
      expect(yield* admin((s) => s.invites(a))).toEqual([])
    }))

  test("nothing but an invite can be revoked as one", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      yield* join("ada")
      const ada = yield* idOf("ada")
      yield* admin((s) => s.createReset(a, ada, home))
      const [link] = yield* sql<{
        token_hash: Uint8Array
      }>`SELECT token_hash FROM one_time_links WHERE purpose = 'reset'`
      const id = Digest.make(Buffer.from(link?.token_hash ?? []).toString("hex"))
      expect(yield* outcome(admin((s) => s.revokeInvite(a, id, home)))).toBe("NotFound")
    }))
})

describe("users", () => {
  test("are listed with what an admin needs to know, and no secret", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      yield* withTotp(yield* join("ada"))
      yield* sql`INSERT INTO identities (provider, subject, user_id, created_at) VALUES (${provider}, 'x', ${a.userId}, 0)`
      yield* sql`
        INSERT INTO identities (provider, subject, user_id, created_at)
        SELECT 'https://old.example.org/', 'x', id, 0 FROM users WHERE username = 'ada'`
      const { items, next } = yield* admin((s) => s.users(a, { after: null, search: null }))
      expect(next).toBeNull()
      expect(items).toEqual([
        {
          ...{ id: yield* idOf("ada"), username: "ada", displayName: "ADA", role: "user", createdAt: start },
          ...{ disabled: false, password: true, totp: true, linked: false, courses: { joined: 0, finished: 0 } },
        },
        {
          ...{ id: a.userId, username: "root", displayName: "ROOT", role: "admin", createdAt: start },
          ...{ disabled: false, password: true, totp: false, linked: true, courses: { joined: 0, finished: 0 } },
        },
      ])
    }))

  test("come in pages, each user once", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      for (let i = 0; i < pageSize; i++) {
        const name = `user-${String(i).padStart(3, "0")}`
        yield* sql`
          INSERT INTO users (id, username, display_name, role, created_at)
          VALUES (${String(i).padStart(26, "0")}, ${name}, ${name}, 'user', 0)`
      }
      const first = yield* admin((s) => s.users(a, { after: null, search: null }))
      const second = yield* admin((s) => s.users(a, { after: first.next, search: null }))
      expect([first.items.length, second.items.length, second.next]).toEqual([pageSize, 1, null])
      expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(pageSize + 1)
    }))

  /** Accounts straight in the database, by username. */
  const people = (names: Readonly<Record<string, string>>) =>
    SqlClient.SqlClient.use((sql) =>
      Effect.forEach(Object.entries(names), ([username, name], i) => {
        const id = String(i).padStart(26, "0")
        return sql`
          INSERT INTO users (id, username, display_name, role, created_at) VALUES (${id}, ${username}, ${name}, 'user', 0)`
      }),
    )

  test("are found by any part of their username or name, whatever the case and the script", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* people({
        ...{ anna: "Grace", bea: "Joanna Doe", cyr: "Роман", umlaut: "Ärne", sharp: "Weiß", sigma: "Νίκος" },
        ...{ under_score: "One", underxscore: "Two", percent: "100% sure", hundred: "1000 sure" },
        ...{ marks: "a*b?c[d]e^f", plain: "axbxcxd" },
      })
      const found = (search: string) =>
        Effect.map(
          admin((s) => s.users(a, { after: null, search })),
          ({ items, total }) => {
            expect(total, search).toBe(items.length)
            return items.map(({ username }) => username)
          },
        )
      for (const [search, names] of [
        ["ANNA", ["anna", "bea"]],
        ["doe", ["bea"]],
        ["рОМ", ["cyr"]],
        ["äR", ["umlaut"]],
        ["weiß", ["sharp"]],
        ["ΚΟΣ", ["sigma"]],
        ["κοσ", ["sigma"]],
        ["_", ["under_score"]],
        ["0%", ["percent"]],
        ["%", ["percent"]],
        ["*", ["marks"]],
        ["?C[D]e^", ["marks"]],
        ["[a-z]", []],
        ["' OR 1=1 --", []],
      ] as const) {
        expect(yield* found(search), search).toEqual(names)
      }
      expect(yield* found("")).toHaveLength(13)
    }))

  test("are found page by page, each once, with the number of all of them", () =>
    Effect.gen(function* () {
      const a = yield* root
      const names = Array.from({ length: 2 * (pageSize + 5) }, (_, i) => `user-${String(i).padStart(3, "0")}`)
      yield* people(Object.fromEntries(names.map((name, i) => [name, i % 2 === 0 ? "Even" : "Odd"])))
      const first = yield* admin((s) => s.users(a, { after: null, search: "even" }))
      const second = yield* admin((s) => s.users(a, { after: first.next, search: "even" }))
      expect([first.items.length, second.items.length, second.next]).toEqual([pageSize, 5, null])
      expect([first.total, second.total]).toEqual([pageSize + 5, pageSize + 5])
      const seen = [...first.items, ...second.items].map(({ username }) => username)
      expect(seen).toEqual(names.filter((_, i) => i % 2 === 0))
    }))

  test("get a reset link, unless they are disabled or not there", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* join("ada")
      const ada = yield* idOf("ada")
      const url = yield* admin((s) => s.createReset(a, ada, home))
      const input = { token: tokenOf(url), password: secret("a new password") }
      expect((yield* accounts((s) => s.resetPassword(input, home)))._tag).toBe("SignedIn")
      expect(yield* outcome(admin((s) => s.createReset(a, nobody, home)))).toBe("NotFound")
      yield* admin((s) => s.setDisabled(a, ada, true, home))
      expect(yield* outcome(admin((s) => s.createReset(a, ada, home)))).toBe("NotFound")
    }))

  test("sign in without a code once TOTP is off", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* withTotp(yield* join("ada"))
      const ada = yield* idOf("ada")
      yield* admin((s) => s.removeTotp(a, ada, home))
      expect((yield* signIn("ada"))._tag).toBe("SignedIn")
      expect(yield* outcome(admin((s) => s.removeTotp(a, nobody, home)))).toBe("NotFound")
    }))

  test("are out at once when disabled, with every invite they made, and can come back", () =>
    Effect.gen(function* () {
      const a = yield* root
      const second = yield* join("second", "admin")
      const theirs = yield* asAdmin(second)
      const invite = yield* admin((s) => s.createInvite(theirs, "admin", home))
      const mine = yield* admin((s) => s.createInvite(a, "user", home))
      const id = yield* idOf("second")
      yield* admin((s) => s.setDisabled(a, id, true, home))
      expect(yield* alive(second)).toBe("Unauthenticated")
      expect(yield* outcome(signIn("second"))).toBe("SignInFailed")
      expect(yield* outcome(accept(invite, "backdoor"))).toBe("LinkInvalid")
      // Authorized a moment before, and still not able to leave a way back in.
      expect(yield* outcome(admin((s) => s.createInvite(theirs, "admin", home)))).toBe("Forbidden")
      expect(yield* outcome(accept(mine, "ada"))).toBe("ok")
      yield* admin((s) => s.setDisabled(a, id, false, home))
      expect(yield* outcome(signIn("second"))).toBe("ok")
      expect(yield* outcome(admin((s) => s.setDisabled(a, nobody, true, home)))).toBe("NotFound")
    }))
})

describe("the role", () => {
  test("changes with the session somebody has, and takes their unused links away with it", () =>
    Effect.gen(function* () {
      const a = yield* root
      const token = yield* join("ada")
      const ada = yield* idOf("ada")
      const setRole = (id: UserId, role: Role) => admin((s) => s.setRole(a, id, role, home))
      expect(yield* outcome(asAdmin(token))).toBe("Forbidden")
      yield* setRole(ada, "admin")
      const theirs = yield* asAdmin(token)
      const used = yield* admin((s) => s.createInvite(theirs, "user", home))
      const unused = yield* admin((s) => s.createInvite(theirs, "admin", home))
      const mine = yield* admin((s) => s.createInvite(a, "user", home))
      yield* accept(used, "bob")

      yield* setRole(ada, "user")
      expect(yield* outcome(asAdmin(token))).toBe("Forbidden")
      expect(yield* alive(token)).toBe("ok")
      expect(yield* outcome(accept(unused, "backdoor"))).toBe("LinkInvalid")
      expect(yield* outcome(accept(mine, "eve"))).toBe("ok")
      expect(yield* outcome(signIn("bob"))).toBe("ok")
      expect(yield* outcome(setRole(nobody, "admin"))).toBe("NotFound")
    }))

  test("is given by nobody who lost their own a moment ago", () =>
    Effect.gen(function* () {
      const a = yield* root
      const theirs = yield* asAdmin(yield* join("second", "admin"))
      const friend = yield* join("friend")
      const give = Effect.flatMap(idOf("friend"), (id) => admin((s) => s.setRole(theirs, id, "admin", home)))
      yield* admin((s) => s.setRole(a, theirs.userId, "user", home))
      expect(yield* outcome(give)).toBe("Forbidden")
      expect(yield* outcome(asAdmin(friend))).toBe("Forbidden")
    }))

  test("needs no linked identity where an admin gets in with a password", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* join("ada")
      const ada = yield* idOf("ada")
      expect(yield* outcome(admin((s) => s.setRole(a, ada, "admin", home)))).toBe("ok")
    }))

  testWith({ adminRequireSso: true })("needs an identity at this provider where admin work needs one", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const token = yield* join("root")
      yield* join("ada")
      yield* sql`UPDATE users SET role = 'admin' WHERE username = 'root'`
      yield* sql`UPDATE sessions SET method = 'oidc'`
      const a = yield* asAdmin(token)
      const ada = yield* idOf("ada")
      const link = (issuer: string) =>
        sql`INSERT INTO identities (provider, subject, user_id, created_at) VALUES (${issuer}, 'ada', ${ada}, 0)`
      const promote = admin((s) => s.setRole(a, ada, "admin", home))
      expect(yield* outcome(promote)).toBe("NotLinked")
      yield* link("https://old.example.org/")
      expect(yield* outcome(promote)).toBe("NotLinked")
      expect(yield* sql`SELECT role FROM users WHERE id = ${ada}`).toEqual([{ role: "user" }])
      yield* link(provider)
      expect(yield* outcome(promote)).toBe("ok")
      expect(yield* sql`SELECT role FROM users WHERE id = ${ada}`).toEqual([{ role: "admin" }])
    }),
  )
})

/** What leaves the site with one admin fewer. */
const fewerAdmins = [
  { what: "disable", take: (a: Authorized<"admin">, id: UserId) => admin((s) => s.setDisabled(a, id, true, home)) },
  {
    what: "make a learner",
    take: (a: Authorized<"admin">, id: UserId) => admin((s) => s.setRole(a, id, "user", home)),
  },
]

describe.each(fewerAdmins)("the last admin, to $what", ({ take }) => {
  const byTheSite = { _tag: "StillNeeded", by: "site" }

  test("is refused, and an admin who cannot get in does not count", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      const go = take(a, a.userId)
      yield* join("ada")
      expect(yield* Effect.flip(go)).toMatchObject(byTheSite)
      yield* join("second", "admin")
      yield* sql`UPDATE users SET password_hash = NULL WHERE username = 'second'`
      expect(yield* Effect.flip(go)).toMatchObject(byTheSite)
      yield* sql`UPDATE users SET password_hash = 'set', disabled = 1 WHERE username = 'second'`
      expect(yield* Effect.flip(go)).toMatchObject(byTheSite)
      expect(yield* outcome(asAdmin(yield* signInAs("root")))).toBe("ok")
      yield* sql`UPDATE users SET disabled = 0 WHERE username = 'second'`
      expect(yield* outcome(go)).toBe("ok")
    }))

  testWith({ adminRequireSso: true })("needs single sign-on to count where admin work needs it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const link = (username: string) => sql`
        INSERT INTO identities (provider, subject, user_id, created_at)
        SELECT ${provider}, username, id, 0 FROM users WHERE username = ${username}`
      const token = yield* join("root")
      yield* join("second")
      yield* sql`UPDATE users SET role = 'admin'`
      yield* sql`UPDATE sessions SET method = 'oidc'`
      yield* link("root")
      const a = yield* asAdmin(token)
      const go = take(a, a.userId)
      expect(yield* Effect.flip(go)).toMatchObject(byTheSite)
      yield* link("second")
      expect(yield* outcome(go)).toBe("ok")
    }),
  )
})

const everything = { user: null, action: null }

describe("the audit log", () => {
  test("says who did what to whom, newest first, in pages", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* withTotp(yield* join("ada"))
      const ada = yield* idOf("ada")
      const there = from("203.0.113.77")
      yield* admin((s) => s.createInvite(a, "admin", there))
      const [invite] = yield* admin((s) => s.invites(a))
      if (invite === undefined) return yield* Effect.die("no invite")
      yield* admin((s) => s.revokeInvite(a, invite.id, there))
      yield* admin((s) => s.createReset(a, ada, there))
      yield* admin((s) => s.removeTotp(a, ada, there))
      yield* admin((s) => s.setDisabled(a, ada, true, there))
      yield* admin((s) => s.setDisabled(a, ada, false, there))
      yield* admin((s) => s.setRole(a, ada, "admin", there))
      const log = yield* admin((s) => s.auditLog(a, { before: null, ...everything }))
      const line = ({ action, actor, subject, network, detail }: (typeof log.items)[number]) =>
        `${action} ${actor} ${subject} ${network} ${JSON.stringify(detail)}`
      expect(log.items.slice(0, 7).map(line)).toEqual([
        'role-changed root ada 203.0.113.0/24 {"role":"admin"}',
        "user-enabled root ada 203.0.113.0/24 {}",
        "user-disabled root ada 203.0.113.0/24 {}",
        "totp-disabled root ada 203.0.113.0/24 {}",
        "reset-created root ada 203.0.113.0/24 {}",
        "invite-revoked root null 203.0.113.0/24 {}",
        'invite-created root null 203.0.113.0/24 {"role":"admin"}',
      ])
      for (let i = 0; i < pageSize; i++) yield* admin((s) => s.setDisabled(a, ada, false, there))
      const first = yield* admin((s) => s.auditLog(a, { before: null, ...everything }))
      const second = yield* admin((s) => s.auditLog(a, { before: first.next, ...everything }))
      expect(first.items).toHaveLength(pageSize)
      expect(second.items.map(({ id }) => id)).toEqual(log.items.map(({ id }) => id))
      expect(second.next).toBeNull()
    }))

  test("shows what somebody did and what was done to them, page by page, each once", () =>
    Effect.gen(function* () {
      const a = yield* root
      const token = yield* join("ada", "admin")
      yield* join("bob")
      const [ada, bob] = [yield* idOf("ada"), yield* idOf("bob")]
      const theirs = yield* asAdmin(token)
      for (let i = 0; i < pageSize; i++) {
        yield* admin((s) => s.setDisabled(theirs, i % 2 === 0 ? bob : ada, false, home))
        yield* admin((s) => s.setDisabled(a, i % 2 === 0 ? ada : bob, false, home))
      }
      const about = { user: "ada", action: null }
      const first = yield* admin((s) => s.auditLog(a, { before: null, ...about }))
      const second = yield* admin((s) => s.auditLog(a, { before: first.next, ...about }))
      const seen = [...first.items, ...second.items]
      // By ada: every round. To ada, by root: every other. And the account that began.
      expect(seen).toHaveLength(pageSize + pageSize / 2 + 1)
      expect([first.items.length, first.total, second.total, second.next]).toEqual([
        pageSize,
        seen.length,
        seen.length,
        null,
      ])
      expect(new Set(seen.map(({ id }) => id)).size).toBe(seen.length)
      expect(seen.map(({ id }) => id)).toEqual(seen.map(({ id }) => id).toSorted((x, y) => y - x))
      expect(seen.every(({ actor, subject }) => actor === "ada" || subject === "ada")).toBe(true)
      expect(seen.some(({ actor }) => actor === "root")).toBe(true)
    }))

  test("is filtered by action, alone and with a user, and by nobody's name", () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* join("ada")
      yield* join("adam")
      const [ada, adam] = [yield* idOf("ada"), yield* idOf("adam")]
      for (const id of [ada, adam]) yield* admin((s) => s.setDisabled(a, id, true, home))
      yield* admin((s) => s.setDisabled(a, ada, false, home))
      const lines = (user: string | null, action: AuditAction | null) =>
        Effect.map(
          admin((s) => s.auditLog(a, { before: null, user, action })),
          ({ items, total }) => {
            expect(total).toBe(items.length)
            return items.map(({ action, subject }) => `${action} ${subject}`)
          },
        )
      expect(yield* lines(null, "user-disabled")).toEqual(["user-disabled adam", "user-disabled ada"])
      expect(yield* lines("ada", "user-disabled")).toEqual(["user-disabled ada"])
      expect(yield* lines("ADA", null)).toEqual(["user-enabled ada", "user-disabled ada", "invite-accepted ada"])
      expect(yield* lines("ad%", null)).toEqual([])
      expect(yield* lines("nobody", null)).toEqual([])
      expect(yield* lines("ada", "totp-enabled")).toEqual([])
    }))

  test("shows what a newer version wrote, after going back to this one", () =>
    Effect.gen(function* () {
      const a = yield* root
      const sql = yield* SqlClient.SqlClient
      yield* sql`
        INSERT INTO audit_events (at, action, actor_id, subject_id, network, detail_json)
        VALUES (0, 'from-the-future', ${a.userId}, NULL, '192.0.2.0/24', '{"new":"word"}')`
      const { items } = yield* admin((s) => s.auditLog(a, { before: null, ...everything }))
      expect(items[0]).toMatchObject({ action: "from-the-future", detail: { new: "word" } })
    }))

  test("is filtered with an index, however long it is", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const plan = (condition: Statement.Fragment) =>
        Effect.map(
          sql<{ detail: string }>`
            EXPLAIN QUERY PLAN SELECT id FROM audit_events WHERE id < 9 AND ${condition} ORDER BY id DESC LIMIT 9`,
          (rows) => rows.map(({ detail }) => detail).join("\n"),
        )
      const byUser = yield* plan(sql`(actor_id = 'x' OR subject_id = 'x')`)
      expect(byUser).toContain("audit_actor")
      expect(byUser).toContain("audit_subject")
      expect(yield* plan(sql`action = 'sign-in'`)).toContain("audit_action")
    }))
})
