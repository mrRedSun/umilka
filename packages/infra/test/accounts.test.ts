/** The rules of docs/DESIGN.md, "Accounts and auth". Races are in accounts-races.test.ts. */
import { describe, expect, it } from "@effect/vitest"
import {
  AccountStore,
  Accounts,
  Auth,
  base32,
  codeBackoff,
  linkLifetimeMs,
  networkBudget,
  passwordBackoff,
  sessionLifetimeMs,
  type UserRow,
} from "@workspace/app"
import { Digest } from "@workspace/domain"
import { Cause, Effect, Fiber, Latch, Layer, Logger, Option, Redacted } from "effect"
import { Kdf } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { KdfLive } from "../src/crypto.ts"
import {
  accept,
  accounts,
  alive,
  codeNow,
  from,
  home,
  join,
  makeAccounts,
  outcome,
  own,
  owner,
  password,
  secret,
  secretIn,
  session,
  signIn,
  tokenOf,
  withTotp,
} from "./accounts-support.ts"

/** The real thing, and what a test wants to happen before each hash. */
const kdfWith = (before: (inputs: string) => Effect.Effect<void>) =>
  Layer.effect(
    Kdf.Kdf,
    Effect.map(Kdf.Kdf, (kdf) =>
      Kdf.Kdf.of({
        derive: (algorithm, bytes, options) =>
          Effect.andThen(
            before(JSON.stringify([algorithm, options.salt.length, options.length])),
            kdf.derive(algorithm, bytes, options),
          ),
      }),
    ),
  ).pipe(Layer.provide(KdfLive))

type World = Layer.Success<ReturnType<typeof makeAccounts>>
const start = Date.UTC(2026, 11, 23, 12)
const test = (name: string, run: () => Effect.Effect<unknown, unknown, World>) =>
  it.effect(name, () => Effect.andThen(TestClock.setTime(start), run()).pipe(Effect.provide(makeAccounts())))
const rows = (table: string) =>
  SqlClient.SqlClient.use((sql) => sql<Record<string, unknown>>`SELECT * FROM ${sql(table)}`)

describe("setup", () => {
  test("offers one link while there is no admin, and the newest one only", () =>
    Effect.gen(function* () {
      const { bootstrap } = yield* Accounts
      const first = Option.getOrThrow(yield* bootstrap)
      const second = Option.getOrThrow(yield* bootstrap)
      expect(Redacted.value(second).origin).toBe("https://learn.example.org")
      expect(Redacted.value(second).pathname).toBe("/setup")
      expect(yield* outcome(accept(first, "ada", { purpose: "setup" }))).toBe("LinkInvalid")
      const { token } = yield* accept(second, "ada", { purpose: "setup" })
      expect((yield* own(token)).principal.canAdmin(false)).toBe(true)
      expect(yield* bootstrap).toEqual(Option.none())
    }))

  test("ends when an admin came some other way, and a disabled admin does not open it again", () =>
    Effect.gen(function* () {
      const { bootstrap } = yield* Accounts
      const link = Option.getOrThrow(yield* bootstrap)
      yield* join("ada", "admin")
      yield* owner((o) => o.setDisabled("ada", true))
      expect(yield* outcome(accept(link, "eve", { purpose: "setup" }))).toBe("LinkInvalid")
      expect(yield* bootstrap).toEqual(Option.none())
    }))
})

describe("links", () => {
  test("carry 32 random bytes in the fragment, kept only as a hash", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      const url = Redacted.value(link)
      expect([url.pathname, url.search]).toEqual(["/invite", ""])
      expect(url.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/)
      const [row] = yield* rows("one_time_links")
      expect(row?.token_hash).toHaveLength(32)
    }))

  test("work once, for their purpose, until they expire", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      const { inspectLink, resetPassword } = yield* Accounts
      expect(yield* outcome(accept(link, "ada", { purpose: "setup" }))).toBe("LinkInvalid")
      expect(yield* outcome(resetPassword({ token: tokenOf(link), password: secret(password) }, home))).toBe(
        "LinkInvalid",
      )
      expect(yield* outcome(inspectLink(tokenOf(link), "invite"))).toBe("ok")
      expect(yield* outcome(inspectLink(tokenOf(link), "reset"))).toBe("LinkInvalid")
      yield* accept(link, "ada")
      expect(yield* outcome(accept(link, "bob"))).toBe("LinkInvalid")
      expect(yield* outcome(inspectLink(tokenOf(link), "invite"))).toBe("LinkInvalid")
      expect(yield* outcome(inspectLink(secret("nonsense"), "invite"))).toBe("LinkInvalid")

      const reset = yield* owner((o) => o.reset("ada"))
      for (const [url, purpose] of [
        [yield* owner((o) => o.invite("user")), "invite"],
        [reset, "reset"],
      ] as const) {
        const lifetime = linkLifetimeMs[purpose]
        yield* TestClock.setTime(start + lifetime - 1)
        expect(yield* outcome(inspectLink(tokenOf(url), purpose))).toBe("ok")
        yield* TestClock.setTime(start + lifetime)
        expect(yield* outcome(inspectLink(tokenOf(url), purpose))).toBe("LinkInvalid")
        yield* TestClock.setTime(start)
      }
      expect(linkLifetimeMs).toEqual({ invite: 7 * 86_400_000, reset: 3_600_000, setup: 86_400_000 })
    }))

  test("survive a name that is taken, in any case, and give their own role", () =>
    Effect.gen(function* () {
      yield* join("ada")
      const link = yield* owner((o) => o.invite("admin"))
      expect(yield* outcome(accept(link, "ada"))).toBe("UsernameTaken")
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE users SET username = 'Ada' WHERE username = 'ada'`
      expect(yield* outcome(accept(link, "ada"))).toBe("UsernameTaken")
      expect((yield* rows("users")).length).toBe(1)
      const { token } = yield* accept(link, "bob")
      expect((yield* own(token)).principal.canAdmin(false)).toBe(true)
    }))
})

describe("signing in", () => {
  test("gives a new session each time and ends the one this browser had", () =>
    Effect.gen(function* () {
      const first = yield* join("ada")
      const second = yield* session("ada", { client: from("198.51.100.7", first) })
      const elsewhere = yield* session(" ADA ")
      expect(Redacted.value(second)).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(new Set([first, second, elsewhere].map(Redacted.value)).size).toBe(3)
      expect([yield* alive(first), yield* alive(second), yield* alive(elsewhere)]).toEqual([
        "Unauthenticated",
        "ok",
        "ok",
      ])
    }))

  test("ends after 30 days, and expired sessions are deleted", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      yield* TestClock.setTime(start + sessionLifetimeMs - 1)
      expect(yield* alive(token)).toBe("ok")
      yield* TestClock.setTime(start + sessionLifetimeMs)
      expect(yield* alive(token)).toBe("Unauthenticated")
      yield* session("ada")
      expect(yield* rows("sessions")).toHaveLength(1)
      expect(sessionLifetimeMs).toBe(30 * 86_400_000)
    }))

  test("fails the same way for every reason", () =>
    Effect.gen(function* () {
      yield* join("ada")
      yield* join("gone")
      yield* owner((o) => o.setDisabled("gone", true))
      const sql = yield* SqlClient.SqlClient
      yield* join("sso")
      yield* sql`UPDATE users SET password_hash = NULL WHERE username = 'sso'`
      const errors = []
      for (const [name, word] of [
        ["ada", "wrong password"],
        ["nobody", password],
        ["gone", password],
        ["sso", password],
        ["not a name!", password],
      ] as const)
        errors.push(yield* Effect.flip(signIn(name, { password: word })))
      expect(new Set(errors.map((error) => JSON.stringify(error)))).toEqual(new Set(['{"_tag":"SignInFailed"}']))
    }))

  test("takes a password however its characters were typed", () =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      yield* accept(link, "ada", { password: "Käsekuchen-ﬁne" })
      expect(yield* outcome(signIn("ada", { password: "Ka\u0308sekuchen-fine" }))).toBe("ok")
    }))

  it.effect("does the same work for a name that exists and one that does not", () => {
    // Not a stopwatch: the hashes made, with their costs, are what takes the time.
    const work: Array<string> = []
    const kdf = kdfWith((inputs) => Effect.sync(() => void work.push(inputs)))
    return Effect.gen(function* () {
      yield* join("ada")
      yield* join("gone")
      yield* owner((o) => o.setDisabled("gone", true))
      const sql = yield* SqlClient.SqlClient
      const did = (name: string) =>
        Effect.gen(function* () {
          yield* sql`DELETE FROM audit_events`
          work.length = 0
          yield* Effect.flip(signIn(name, { password: "wrong password" }))
          return { work: [...work], audited: (yield* rows("audit_events")).map(({ action }) => action) }
        })
      const known = yield* did("ada")
      expect(known.work).toHaveLength(1)
      expect(known.audited).toEqual(["sign-in-failed"])
      expect(yield* did("nobody")).toEqual(known)
      expect(yield* did("gone")).toEqual(known)
      // And none for a name that cannot exist, which everyone may know.
      expect((yield* did("not a name!")).work).toEqual([])
      // Nor for a guess that has to wait: the limit is there to save them.
      for (let i = 0; i < passwordBackoff.free; i++) yield* Effect.flip(signIn("ada", { password: "wrong password" }))
      expect(yield* did("ada")).toEqual({ work: [], audited: [] })
    }).pipe(Effect.provide(makeAccounts({ kdf })))
  })

  it.live("hashes two passwords at once, and one goes on when its visitor leaves", () => {
    let running = 0
    let most = 0
    const slow = Latch.makeUnsafe(true)
    const kdf = kdfWith(() =>
      Effect.gen(function* () {
        running += 1
        most = Math.max(most, running)
        yield* slow.await
        running -= 1
      }),
    )
    return Effect.gen(function* () {
      yield* slow.close
      most = 0
      const visitors = yield* Effect.forEach([1, 2, 3, 4], (i) => Effect.forkChild(Effect.exit(signIn(`name${i}`))))
      yield* Effect.sleep(20)
      expect(running).toBe(2)
      for (const visitor of visitors) yield* Effect.forkChild(Fiber.interrupt(visitor))
      const late = yield* Effect.forkChild(Effect.exit(signIn("late")))
      yield* Effect.sleep(20)
      expect(most).toBe(2)
      yield* slow.open
      yield* Fiber.join(late)
      expect(most).toBe(2)
    }).pipe(Effect.provide(makeAccounts({ kdf })))
  })
})

describe("limits on signing in", () => {
  const guess = (name: string, i: number, word = "wrong password") =>
    signIn(name, { password: word, client: from(`203.0.${i >> 8}.${i & 255}`) })

  test("slow an account down after five wrong passwords from any network, known or not", () =>
    Effect.gen(function* () {
      yield* join("ada")
      const waits = (name: string, i: number) =>
        Effect.match(guess(name, i), {
          onFailure: (error) => (error._tag === "RateLimited" ? error.retryAfterMs : 0),
          onSuccess: () => -1,
        })
      const seen: Record<string, Array<number>> = {}
      for (const name of ["ada", "nobody"]) {
        const found: Array<number> = []
        for (let i = 0; i < 18; i++) {
          let wait = yield* waits(name, i)
          if (wait > 0) {
            found.push(wait)
            // A refusal is not a try: a moment before the end it still waits, and no longer than before.
            yield* TestClock.adjust(wait - 1)
            expect(yield* waits(name, i)).toBe(1)
            yield* TestClock.adjust(1)
            wait = yield* waits(name, i)
          }
          expect(wait).toBe(0)
        }
        seen[name] = found.map((wait) => wait / 1000)
      }
      expect(seen.ada).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 900, 900, 900])
      expect(seen.nobody).toEqual(seen.ada)
    }))

  test("make the right password wait too, then start over", () =>
    Effect.gen(function* () {
      yield* join("ada")
      for (let i = 0; i < passwordBackoff.free; i++) yield* Effect.flip(guess("ada", i))
      expect(yield* outcome(guess("ada", 9, password))).toBe("RateLimited")
      yield* TestClock.adjust(1_000)
      expect(yield* outcome(guess("ada", 9, password))).toBe("ok")
      for (let i = 0; i < passwordBackoff.free; i++) expect(yield* outcome(guess("ada", i))).toBe("SignInFailed")
    }))

  test("charge guesses made at the same time one by one", () =>
    Effect.gen(function* () {
      yield* join("ada")
      const tries = Array.from({ length: 20 }, (_, i) => outcome(guess("ada", i)))
      const results = yield* Effect.all(tries, { concurrency: "unbounded" })
      expect(results.filter((result) => result === "SignInFailed")).toHaveLength(passwordBackoff.free)
      expect(results.filter((result) => result === "RateLimited")).toHaveLength(20 - passwordBackoff.free)
    }))

  test("count a network, an IPv6 one by its /64, before the account", () =>
    Effect.gen(function* () {
      yield* join("ada")
      const names = (n: number) => `name${n}`
      for (let i = 0; i < networkBudget.burst; i++) {
        const client = from(`2001:db8:1:2:${i.toString(16)}::1`)
        expect(yield* outcome(signIn(names(i), { client }))).toBe("SignInFailed")
      }
      const same = from("2001:db8:1:2:ffff:ffff:ffff:ffff")
      for (let i = 0; i < 10; i++) expect(yield* outcome(signIn("ada", { client: same }))).toBe("RateLimited")
      // The refusals above were not held against the account.
      expect(yield* outcome(signIn("ada", { client: from("2001:db8:1:3::1") }))).toBe("ok")
      yield* TestClock.adjust(networkBudget.refillMs)
      expect(yield* outcome(signIn("ada", { client: same }))).toBe("ok")
    }))

  test("do not count a name that cannot exist", () =>
    Effect.gen(function* () {
      yield* join("ada")
      for (let i = 0; i < networkBudget.burst * 2; i++) yield* Effect.flip(signIn("not a name!"))
      expect(yield* outcome(signIn("ada"))).toBe("ok")
      expect(yield* rows("audit_events")).toHaveLength(3)
    }))

  test("hold for the current password too, when a session tries to change it", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const a = yield* own(token)
      const change = (current: string) =>
        outcome(
          accounts((s) =>
            s.changePassword(a, { current: secret(current), next: secret("another password") }, token, home),
          ),
        )
      for (let i = 0; i < 5; i++) expect(yield* change("wrong password")).toBe("SignInFailed")
      expect(yield* change(password)).toBe("RateLimited")
      // Guessing there does not keep the owner from signing in.
      expect(yield* outcome(signIn("ada"))).toBe("ok")
      yield* TestClock.adjust(1_000)
      expect(yield* change(password)).toBe("ok")
    }))
})

describe("TOTP", () => {
  test("is off until a code confirms it, then asked for after the password", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const a = yield* own(token)
      const { otpauthUri } = yield* accounts((s) => s.beginTotp(a))
      expect(Redacted.value(otpauthUri)).toMatch(/^otpauth:\/\/totp\/umilka:ada\?secret=[A-Z2-7]{32}&issuer=umilka$/)
      expect(yield* outcome(signIn("ada"))).toBe("ok")
      expect(yield* outcome(accounts((s) => s.disableTotp(a, "000000", home)))).toBe("TotpChanged")

      const key = yield* withTotp(token)
      expect((yield* accounts((s) => s.overview(a, token))).totp).toBe(true)
      const before = (yield* rows("sessions")).length
      expect(yield* signIn("ada")).toEqual({ _tag: "TotpRequired" })
      expect(yield* rows("sessions")).toHaveLength(before)
      expect(yield* outcome(signIn("ada", { password: "wrong password", totp: yield* codeNow(key) }))).toBe(
        "SignInFailed",
      )
      expect(yield* outcome(signIn("ada", { totp: "12345" }))).toBe("SignInFailed")
      const code = yield* codeNow(key)
      expect(yield* outcome(signIn("ada", { totp: `${code.slice(0, 3)} ${code.slice(3)}` }))).toBe("ok")
      // It cannot be replaced while it is on.
      expect(yield* outcome(accounts((s) => s.beginTotp(a)))).toBe("TotpChanged")
      expect(yield* outcome(accounts((s) => s.confirmTotp(a, code, home)))).toBe("TotpChanged")
    }))

  test("takes a code once, and none from before the last one taken", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const key = yield* withTotp(token)
      const [before, now, after] = [yield* codeNow(key, -1), yield* codeNow(key), yield* codeNow(key, 1)]
      const tried = (totp: string) => outcome(signIn("ada", { totp }))
      // The code that turned it on is used up.
      expect(yield* tried(before)).toBe("SignInFailed")
      expect(yield* tried(now)).toBe("ok")
      expect(yield* tried(now)).toBe("SignInFailed")
      expect(yield* tried(after)).toBe("ok")
      expect(yield* tried(now)).toBe("SignInFailed")
      yield* TestClock.adjust(30_000)
      const a = yield* own(token)
      expect(yield* outcome(accounts((s) => s.disableTotp(a, after, home)))).toBe("SignInFailed")
      yield* TestClock.adjust(30_000)
      const next = yield* codeNow(key)
      expect(yield* outcome(accounts((s) => s.disableTotp(a, next, home)))).toBe("ok")
      expect(yield* outcome(signIn("ada"))).toBe("ok")
      const [row] = yield* rows("users")
      expect([row?.totp_secret, row?.totp_enabled]).toEqual([null, 0])
    }))

  test("accepts the step before and after, for clocks that differ, and no more", () =>
    Effect.gen(function* () {
      const key = yield* withTotp(yield* join("ada"))
      expect(yield* outcome(signIn("ada", { totp: yield* codeNow(key, 2) }))).toBe("SignInFailed")
      expect(yield* outcome(signIn("ada", { totp: yield* codeNow(key, 1) }))).toBe("ok")
    }))

  test("takes five wrong codes an hour, wherever they are tried, and right ones do not count", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const a = yield* own(token)
      const key = yield* withTotp(token)
      for (let i = 0; i < 8; i++) {
        yield* TestClock.adjust(30_000)
        yield* signIn("ada", { totp: yield* codeNow(key) })
      }
      const code = (then: "sign in" | "turn off", totp: string) =>
        then === "sign in" ? outcome(signIn("ada", { totp })) : outcome(accounts((s) => s.disableTotp(a, totp, home)))
      for (const then of ["sign in", "turn off", "sign in", "turn off", "sign in"] as const) {
        expect(yield* code(then, "000000")).toBe("SignInFailed")
      }
      yield* TestClock.adjust(codeBackoff.forgetMs - 60_000)
      expect(yield* code("turn off", yield* codeNow(key))).toBe("RateLimited")
      expect(yield* code("sign in", yield* codeNow(key))).toBe("RateLimited")
      yield* TestClock.adjust(60_000)
      expect(yield* code("sign in", yield* codeNow(key))).toBe("ok")
    }))

  test("confirms only the secret offered last", () =>
    Effect.gen(function* () {
      const a = yield* own(yield* join("ada"))
      const first = yield* accounts((s) => s.beginTotp(a))
      yield* accounts((s) => s.beginTotp(a))
      const code = yield* codeNow(secretIn(first.otpauthUri))
      expect(yield* outcome(accounts((s) => s.confirmTotp(a, code, home)))).toBe("SignInFailed")
    }))

  test("keeps its secret sealed, and bound to its account", () =>
    Effect.gen(function* () {
      const ada = yield* join("ada")
      const key = yield* withTotp(ada)
      yield* join("bob")
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* sql<{ totp_secret: Uint8Array }>`SELECT totp_secret FROM users WHERE username = 'ada'`
      expect(Buffer.from(row?.totp_secret ?? []).includes(Buffer.from(key))).toBe(false)
      yield* sql`UPDATE users SET totp_enabled = 1, totp_secret = ${row?.totp_secret} WHERE username = 'bob'`
      const exit = yield* Effect.exit(signIn("bob", { totp: yield* codeNow(key) }))
      expect(exit._tag === "Failure" && Cause.hasDies(exit.cause)).toBe(true)
      // The password is asked first, so this says nothing to somebody who does not know it.
      expect(yield* outcome(signIn("bob", { password: "wrong password" }))).toBe("SignInFailed")
    }))

  test("can be removed by the server's owner", () =>
    Effect.gen(function* () {
      yield* withTotp(yield* join("ada"))
      yield* owner((o) => o.removeTotp("ada"))
      expect(yield* outcome(signIn("ada"))).toBe("ok")
      expect(yield* outcome(owner((o) => o.removeTotp("nobody")))).toBe("NotFound")
    }))
})

describe("a session opens only for the account that was checked", () => {
  /** What the store is asked last, after the password and the code: here what comes between can be put. */
  const open = (seen: UserRow) =>
    AccountStore.use((store) =>
      store.openSession(
        {
          tokenHash: Digest.make("5e".repeat(32)),
          method: "password",
          expiresAt: start + sessionLifetimeMs,
          replaces: null,
        },
        seen,
      ),
    )
  const seenNow = (username: string) =>
    Effect.map(
      AccountStore.use((store) => store.userByUsername(username)),
      Option.getOrThrow,
    )

  test("not when its authenticator was replaced after the code", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      yield* withTotp(token)
      const seen = yield* seenNow("ada")
      yield* owner((o) => o.removeTotp("ada"))
      yield* withTotp(token)
      const before = yield* rows("sessions")
      expect(yield* open(seen)).toBe(false)
      expect(yield* rows("sessions")).toEqual(before)
      expect(yield* open(yield* seenNow("ada"))).toBe(true)
    }))

  test("also when an authenticator was offered since, and not turned on", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const seen = yield* seenNow("ada")
      const a = yield* own(token)
      yield* accounts((s) => s.beginTotp(a))
      expect((yield* seenNow("ada")).totp?.enabled).toBe(false)
      expect(yield* open(seen)).toBe(true)
      // Offered before the sign-in and again during it.
      const offered = yield* seenNow("ada")
      yield* accounts((s) => s.beginTotp(a))
      yield* SqlClient.SqlClient.use((sql) => sql`DELETE FROM sessions`)
      expect(yield* open(offered)).toBe(true)
    }))
})

describe("sessions end", () => {
  const three = Effect.gen(function* () {
    const [a, b] = [yield* join("ada"), yield* session("ada")]
    return { a, b, other: yield* join("bob") }
  })
  const state = ({ a, b, other }: Effect.Success<typeof three>) => Effect.all([alive(a), alive(b), alive(other)])

  test("others only, when the password is changed", () =>
    Effect.gen(function* () {
      const all = yield* three
      const reset = yield* owner((o) => o.reset("ada"))
      const a = yield* own(all.a)
      const next = "a new password"
      yield* accounts((s) => s.changePassword(a, { current: secret(password), next: secret(next) }, all.a, home))
      expect(yield* state(all)).toEqual(["ok", "Unauthenticated", "ok"])
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* outcome(signIn("ada", { password: next }))).toBe("ok")
      expect(yield* outcome(accounts((s) => s.inspectLink(tokenOf(reset), "reset")))).toBe("LinkInvalid")
    }))

  test("all, when it is reset, and the reset signs in", () =>
    Effect.gen(function* () {
      const all = yield* three
      const old = yield* owner((o) => o.reset("ada"))
      const link = yield* owner((o) => o.reset("ada"))
      const { inspectLink, resetPassword } = yield* Accounts
      expect(yield* outcome(inspectLink(tokenOf(old), "reset"))).toBe("LinkInvalid")
      expect(yield* inspectLink(tokenOf(link), "reset")).toEqual({ username: "ada", password: true })
      for (let i = 0; i < 5; i++) yield* Effect.flip(signIn("ada", { password: "wrong password" }))
      const result = yield* resetPassword({ token: tokenOf(link), password: secret("a new password") }, home)
      expect(yield* state(all)).toEqual(["Unauthenticated", "Unauthenticated", "ok"])
      expect(result._tag === "SignedIn" && (yield* alive(result.session.token))).toBe("ok")
      expect(yield* outcome(signIn("ada", { password: "a new password" }))).toBe("ok")
      expect(yield* outcome(resetPassword({ token: tokenOf(link), password: secret(password) }, home))).toBe(
        "LinkInvalid",
      )
    }))

  test("all, when it is reset with TOTP on, and the link does not stand in for the code", () =>
    Effect.gen(function* () {
      const all = yield* three
      yield* withTotp(all.a)
      const link = yield* owner((o) => o.reset("ada"))
      const { resetPassword } = yield* Accounts
      const result = yield* resetPassword({ token: tokenOf(link), password: secret("a new password") }, home)
      expect(result).toEqual({ _tag: "TotpRequired" })
      expect(yield* state(all)).toEqual(["Unauthenticated", "Unauthenticated", "ok"])
      expect(yield* rows("sessions")).toHaveLength(1)
      expect(yield* signIn("ada", { password: "a new password" })).toEqual({ _tag: "TotpRequired" })
    }))

  test("all, when the account is disabled, whose links stop working too", () =>
    Effect.gen(function* () {
      const all = yield* three
      const link = yield* owner((o) => o.reset("ada"))
      yield* owner((o) => o.setDisabled("ada", true))
      expect(yield* state(all)).toEqual(["Unauthenticated", "Unauthenticated", "ok"])
      const { inspectLink, resetPassword } = yield* Accounts
      expect(yield* outcome(inspectLink(tokenOf(link), "reset"))).toBe("LinkInvalid")
      expect(yield* outcome(resetPassword({ token: tokenOf(link), password: secret(password) }, home))).toBe(
        "LinkInvalid",
      )
      yield* owner((o) => o.setDisabled("ada", false))
      expect(yield* state(all)).toEqual(["Unauthenticated", "Unauthenticated", "ok"])
      expect(yield* outcome(signIn("ada"))).toBe("ok")
    }))

  test("the caller's own, or all others, on request", () =>
    Effect.gen(function* () {
      const all = yield* three
      const a = yield* own(all.a)
      expect((yield* accounts((s) => s.overview(a, all.a))).otherSessions).toBe(1)
      yield* accounts((s) => s.signOutOthers(a, all.a, home))
      expect(yield* state(all)).toEqual(["ok", "Unauthenticated", "ok"])
      expect((yield* accounts((s) => s.overview(a, all.a))).otherSessions).toBe(0)
      yield* accounts((s) => s.signOut(all.a, home))
      yield* accounts((s) => s.signOut(secret("nonsense"), home))
      expect(yield* state(all)).toEqual(["Unauthenticated", "Unauthenticated", "ok"])
    }))

  test("and a disabled account counts at once, whatever its row in sessions says", () =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE users SET disabled = 1`
      expect(yield* alive(token)).toBe("Unauthenticated")
      const { whoami } = yield* Auth
      expect(yield* whoami(Option.some(token))).toEqual(Option.none())
    }))

  test("a reset link for another account ends this browser's session only when it opens one", () =>
    Effect.gen(function* () {
      const { resetPassword } = yield* Accounts
      const ada = yield* join("ada")
      yield* withTotp(yield* join("bob"))
      yield* join("eve")
      const use = (link: Redacted.Redacted<URL>) =>
        resetPassword({ token: tokenOf(link), password: secret("a new password") }, from("198.51.100.7", ada))
      expect((yield* use(yield* owner((o) => o.reset("bob"))))._tag).toBe("TotpRequired")
      expect(yield* alive(ada)).toBe("ok")
      expect((yield* use(yield* owner((o) => o.reset("eve"))))._tag).toBe("SignedIn")
      expect(yield* alive(ada)).toBe("Unauthenticated")
    }))
})

describe("secrets", () => {
  it.effect("are in no log line, database row or error, and what happened is", () => {
    const logged: Array<string> = []
    const Capture = Logger.layer([Logger.make((entry) => logged.push(JSON.stringify(entry.message)))])
    return Effect.gen(function* () {
      yield* TestClock.setTime(start)
      const secrets: Array<string> = []
      const errors: Array<unknown> = []
      const keep = (...values: ReadonlyArray<Redacted.Redacted<string>>) => secrets.push(...values.map(Redacted.value))
      const typed = "hunter2-hunter2"
      const invite = yield* owner((o) => o.invite("user"))
      const setup = Option.getOrThrow(yield* accounts((a) => a.bootstrap))
      const { token } = yield* accept(invite, "ada")
      const key = yield* withTotp(token)
      const code = yield* codeNow(key)
      errors.push(yield* Effect.flip(signIn("ada", { password: typed })))
      // People type their password into the name field.
      errors.push(yield* Effect.flip(signIn(typed, { password: typed })))
      errors.push(yield* Effect.flip(signIn("ada", { totp: "918273" })))
      const next = yield* session("ada", { totp: code })
      const reset = yield* owner((o) => o.reset("ada"))
      yield* accounts((a) => a.resetPassword({ token: tokenOf(reset), password: secret(typed) }, home))
      errors.push(yield* Effect.flip(accept(invite, "eve")))
      keep(tokenOf(invite), tokenOf(setup), tokenOf(reset), token, next)
      secrets.push(password, typed, base32(key), code, "918273", home.address)

      const sql = yield* SqlClient.SqlClient
      const tables = yield* sql<{ name: string }>`SELECT name FROM sqlite_master WHERE type = 'table'`
      let dump = ""
      for (const { name } of tables) {
        for (const row of yield* rows(name)) {
          for (const value of Object.values(row)) {
            dump += `${value instanceof Uint8Array ? Buffer.from(value).toString("latin1") : String(value)}\n`
          }
        }
      }
      const said = `${dump}${JSON.stringify(errors)}${errors.map(String).join()}${logged.join()}`
      expect(secrets.filter((text) => said.includes(text))).toEqual([])
      expect(said.includes(Buffer.from(key).toString("latin1"))).toBe(false)
      expect(logged).toEqual([])

      const events = yield* rows("audit_events")
      expect(events.map(({ action, network, detail_json }) => `${action} ${network} ${detail_json}`)).toEqual([
        'invite-created local {"role":"user","by":"owner"}',
        'invite-accepted 198.51.100.0/24 {"method":"password"}',
        "totp-enabled 198.51.100.0/24 {}",
        'sign-in-failed 198.51.100.0/24 {"reason":"password"}',
        'sign-in-failed 198.51.100.0/24 {"reason":"password"}',
        'sign-in-failed 198.51.100.0/24 {"reason":"code"}',
        'sign-in 198.51.100.0/24 {"method":"password"}',
        'reset-created local {"by":"owner"}',
        'password-reset 198.51.100.0/24 {"sessions":"all"}',
      ])
    }).pipe(Effect.provide(makeAccounts()), Effect.provide(Capture))
  })
})
