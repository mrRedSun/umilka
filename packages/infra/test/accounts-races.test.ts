/**
 * Two things at once. First with something held open in the middle, where the order is certain; then
 * with threads that each have their own connection to one database file, where it is not.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join as joinPath } from "node:path"
import { Worker } from "node:worker_threads"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer, ManagedRuntime, Option, Redacted } from "effect"
import { Kdf } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { afterAll, beforeAll } from "vitest"
import { KdfLive } from "../src/crypto.ts"
import type { Move, Race } from "./accounts-racer.ts"
import {
  accept,
  accounts,
  alive,
  codeNow,
  home,
  join,
  makeAccounts,
  outcome,
  own,
  owner,
  password,
  provider,
  secret,
  secretIn,
  session,
  signIn,
  tokenOf,
  withTotp,
} from "./accounts-support.ts"

type World = Layer.Success<ReturnType<typeof makeAccounts>>
const sessions = SqlClient.SqlClient.use((sql) => sql`SELECT * FROM sessions`)

describe("while a password is being hashed", () => {
  /** Runs once, after the next hash is made and before its result is used. */
  const held = (
    name: string,
    run: (
      during: (what: Effect.Effect<unknown, unknown, World>) => Effect.Effect<void>,
    ) => Effect.Effect<unknown, unknown, World>,
  ) =>
    it.effect(name, () =>
      Effect.gen(function* () {
        let pending: Effect.Effect<unknown, unknown> | null = null
        const Holding = Layer.effect(
          Kdf.Kdf,
          Effect.map(Kdf.Kdf, (kdf) =>
            Kdf.Kdf.of({
              derive: (...args) =>
                Effect.tap(kdf.derive(...args), () => {
                  const now = pending
                  pending = null
                  return now === null ? Effect.void : Effect.orDie(now)
                }),
            }),
          ),
        ).pipe(Layer.provide(KdfLive))
        yield* TestClock.setTime(Date.UTC(2026, 11, 23))
        yield* Effect.gen(function* () {
          const world = yield* Effect.context<World>()
          yield* run((what) =>
            Effect.sync(() => {
              pending = Effect.provide(what, world)
            }),
          )
          expect(pending).toBeNull()
        }).pipe(Effect.provide(makeAccounts({ kdf: Holding })))
      }),
    )

  held("disabling the account keeps the sign-in out", (during) =>
    Effect.gen(function* () {
      yield* join("ada")
      yield* during(owner((o) => o.setDisabled("ada", true)))
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* sessions).toEqual([])
    }),
  )

  held("a reset keeps a sign-in with the old password out", (during) =>
    Effect.gen(function* () {
      yield* join("ada")
      const link = yield* owner((o) => o.reset("ada"))
      yield* during(
        accounts((a) => a.resetPassword({ token: tokenOf(link), password: secret("a new password") }, home)),
      )
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* sessions).toHaveLength(1)
    }),
  )

  held("turning TOTP on keeps a sign-in without a code out", (during) =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      yield* during(withTotp(token))
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
      expect(yield* sessions).toHaveLength(1)
    }),
  )

  held("a reset wins over a password change that began before it", (during) =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const auth = yield* own(token)
      const link = yield* owner((o) => o.reset("ada"))
      yield* during(
        accounts((a) => a.resetPassword({ token: tokenOf(link), password: secret("from the reset") }, home)),
      )
      const input = { current: secret(password), next: secret("from the change") }
      expect(yield* outcome(accounts((a) => a.changePassword(auth, input, token, home)))).toBe("SignInFailed")
      expect(yield* outcome(signIn("ada", { password: "from the change" }))).toBe("SignInFailed")
      expect(yield* outcome(signIn("ada", { password: "from the reset" }))).toBe("ok")
    }),
  )

  held("signing out ends a password change from that session", (during) =>
    Effect.gen(function* () {
      const token = yield* join("ada")
      const auth = yield* own(token)
      yield* during(accounts((a) => a.signOut(token, home)))
      const input = { current: secret(password), next: secret("from the change") }
      expect(yield* outcome(accounts((a) => a.changePassword(auth, input, token, home)))).toBe("SignInFailed")
      expect(yield* outcome(signIn("ada"))).toBe("ok")
    }),
  )

  held("somebody else uses the link", (during) =>
    Effect.gen(function* () {
      const link = yield* owner((o) => o.invite("user"))
      yield* during(accept(link, "eve"))
      expect(yield* outcome(accept(link, "ada"))).toBe("LinkInvalid")
      expect(yield* outcome(signIn("ada"))).toBe("SignInFailed")
    }),
  )

  held("another admin finishes the setup", (during) =>
    Effect.gen(function* () {
      const link = Option.getOrThrow(yield* accounts((a) => a.bootstrap))
      yield* during(join("ada", "admin"))
      expect(yield* outcome(accept(link, "eve", { purpose: "setup" }))).toBe("LinkInvalid")
    }),
  )
})

describe("from several connections at the same moment", () => {
  const directory = mkdtempSync(joinPath(tmpdir(), "umilka-races-"))
  const filename = joinPath(directory, "app.sqlite")
  const runtime = ManagedRuntime.make(makeAccounts({ filename }))
  const here = <A, E>(run: Effect.Effect<A, E, World>) => runtime.runPromise(run)
  let threads: ReadonlyArray<Worker> = []
  const race = (moves: ReadonlyArray<Move>): Promise<ReadonlyArray<string>> => {
    const gate = new Int32Array(new SharedArrayBuffer(4))
    return Promise.all(
      moves.map(
        (move, i) =>
          new Promise<string>((resolve, reject) => {
            const thread = threads[i]
            if (thread === undefined) return reject(new Error("too few threads"))
            thread.once("message", resolve)
            const entry: Race = { gate, racers: moves.length, move }
            thread.postMessage(entry)
          }),
      ),
    )
  }
  const four = [0, 1, 2, 3]
  const wins = (results: ReadonlyArray<string>) => results.filter((result) => result === "ok").length
  beforeAll(async () => {
    // Makes the database before the threads open it.
    await here(join("first", "admin"))
    threads = four.map(() => new Worker(new URL("./accounts-racer.ts", import.meta.url), { workerData: filename }))
    await Promise.all(threads.map((thread) => new Promise((resolve) => thread.once("message", resolve))))
  }, 30_000)
  afterAll(async () => {
    await Promise.all(threads.map((thread) => thread.terminate()))
    await runtime.dispose()
    rmSync(directory, { recursive: true, force: true })
  })

  it("one invite makes one account", async () => {
    for (const round of four) {
      const link = await here(owner((o) => o.invite("user")))
      const token = Redacted.value(tokenOf(link))
      const names = four.map((i) => `guest-${round}-${i}`)
      const results = await race(names.map((username) => ({ do: "accept", purpose: "invite", token, username })))
      expect([...results].sort()).toEqual(["LinkInvalid", "LinkInvalid", "LinkInvalid", "ok"])
      const made = await here(
        SqlClient.SqlClient.use((sql) => sql`SELECT id FROM users WHERE ${sql.in("username", names)}`),
      )
      expect(made).toHaveLength(1)
    }
  })

  it("one name goes to one of two invites, and the other can still be used", async () => {
    for (const round of four) {
      const links = await here(Effect.all([owner((o) => o.invite("user")), owner((o) => o.invite("user"))]))
      const username = `same-${round}`
      const results = await race(
        links.map((link) => ({ do: "accept", purpose: "invite", token: Redacted.value(tokenOf(link)), username })),
      )
      expect([...results].sort()).toEqual(["UsernameTaken", "ok"])
      const left = links[results.indexOf("UsernameTaken")]
      if (left === undefined) throw new Error("both links were used")
      expect(await here(outcome(accept(left, `other-${round}`)))).toBe("ok")
    }
  })

  it("one reset link sets one password", async () => {
    await here(join("reset"))
    for (const round of four) {
      const link = await here(owner((o) => o.reset("reset")))
      const words = four.map((i) => `new password ${round} ${i}`)
      const token = Redacted.value(tokenOf(link))
      const results = await race(words.map((word) => ({ do: "reset", token, password: word })))
      expect(wins(results)).toBe(1)
      const winner = words[results.indexOf("ok")]
      expect(await here(outcome(signIn("reset", { password: winner ?? "" })))).toBe("ok")
    }
  })

  it("one code signs in once, and turns TOTP on once", async () => {
    for (const round of four) {
      const username = `coded-${round}`
      const { token, code } = await here(
        Effect.gen(function* () {
          const token = yield* join(username)
          const auth = yield* own(token)
          const { otpauthUri } = yield* accounts((a) => a.beginTotp(auth))
          return {
            token,
            code: { now: yield* codeNow(secretIn(otpauthUri)), next: yield* codeNow(secretIn(otpauthUri), 1) },
          }
        }),
      )
      const confirm: Move = { do: "confirm TOTP", session: Redacted.value(token), code: code.now }
      expect(wins(await race([confirm, confirm, confirm]))).toBe(1)
      const enter: Move = { do: "sign in", username, password, totp: code.next }
      expect(wins(await race([enter, enter, enter, enter]))).toBe(1)
    }
  })

  it("a disabled account has no session left, whoever came first", async () => {
    for (const round of [...four, ...four]) {
      const username = `leaving-${round}`
      await here(Effect.ignore(join(username)))
      await here(owner((o) => o.setDisabled(username, false)))
      const enter: Move = { do: "sign in", username, password, totp: null }
      await race([enter, enter, { do: "disable", username }, enter])
      const left = await here(
        SqlClient.SqlClient.use(
          (sql) => sql`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.username = ${username}`,
        ),
      )
      expect(left).toEqual([])
    }
  })

  /** The admins of the rounds before are out of the way, so the two of this round are all there are. */
  const twoAdmins = (round: number) =>
    here(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`UPDATE users SET role = 'user'`
        const names = [`admin-${round}-a`, `admin-${round}-b`]
        const tokens = [
          Redacted.value(yield* join(names[0] ?? "", "admin")),
          Redacted.value(yield* join(names[1] ?? "", "admin")),
        ]
        const ids = yield* sql<{ id: string }>`SELECT id FROM users WHERE role = 'admin' ORDER BY username`
        return { tokens, ids: ids.map(({ id }) => id) }
      }),
    )
  const adminsLeft = SqlClient.SqlClient.use(
    (sql) => sql`
      SELECT 1 FROM users u WHERE role = 'admin' AND disabled = 0
        AND (password_hash IS NOT NULL OR EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id))`,
  )

  it("two admins who disable each other leave one", async () => {
    for (const round of [...four, ...four].map((_, i) => i)) {
      const { tokens, ids } = await twoAdmins(round)
      const [a = "", b = ""] = tokens
      const results = await race([
        { do: "disable as admin", session: a, userId: ids[1] ?? "" },
        { do: "disable as admin", session: b, userId: ids[0] ?? "" },
      ])
      expect(wins(results)).toBe(1)
      expect(await here(adminsLeft)).toHaveLength(1)
    }
  })

  it("two admins who make each other a learner leave one", async () => {
    for (const round of [...four, ...four].map((_, i) => i + 200)) {
      const { tokens, ids } = await twoAdmins(round)
      const [a = "", b = ""] = tokens
      const results = await race([
        { do: "demote as admin", session: a, userId: ids[1] ?? "" },
        { do: "demote as admin", session: b, userId: ids[0] ?? "" },
      ])
      expect(wins(results)).toBe(1)
      expect(await here(adminsLeft)).toHaveLength(1)
    }
  })

  it("a demotion and a disable at once leave an admin who gets in", async () => {
    for (const round of four.map((i) => i + 300)) {
      const { tokens, ids } = await twoAdmins(round)
      const [a = "", b = ""] = tokens
      const results = await race([
        { do: "demote as admin", session: a, userId: ids[1] ?? "" },
        { do: "disable as admin", session: b, userId: ids[0] ?? "" },
      ])
      expect(wins(results)).toBe(1)
      expect(await here(adminsLeft)).toHaveLength(1)
    }
  })

  it("two disables and an unlink at once leave an admin who gets in", async () => {
    for (const round of four.map((i) => i + 100)) {
      const { tokens, ids } = await twoAdmins(round)
      await here(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient
          for (const id of ids) {
            yield* sql`INSERT INTO identities (provider, subject, user_id, created_at) VALUES (${provider}, ${id}, ${id}, 0)`
          }
          // Single sign-on is the second one's only way in.
          yield* sql`UPDATE users SET password_hash = NULL WHERE id = ${ids[1] ?? ""}`
        }),
      )
      const [a = "", b = ""] = tokens
      await race([
        { do: "disable as admin", session: b, userId: ids[0] ?? "" },
        { do: "unlink", session: b, subject: ids[1] ?? "" },
        { do: "disable as admin", session: a, userId: ids[1] ?? "" },
      ])
      expect(await here(adminsLeft)).toHaveLength(1)
    }
  })

  it("one identity goes to one of two accounts", async () => {
    for (const round of four) {
      const tokens = await here(Effect.all([join(`linker-${round}-a`), join(`linker-${round}-b`)]))
      const results = await race(
        tokens.map((token) => ({ do: "link", session: Redacted.value(token), subject: `shared-${round}` })),
      )
      expect([...results].sort()).toEqual(["ok", "taken"])
    }
  })

  it("one account gets one of two identities", async () => {
    for (const round of four) {
      const token = Redacted.value(await here(join(`twice-${round}`)))
      const results = await race(
        ["x", "y"].map((name) => ({ do: "link", session: token, subject: `${name}-${round}` })),
      )
      expect([...results].sort()).toEqual(["another", "ok"])
    }
  })

  it("two password changes leave one winner, its password and its session", async () => {
    let current = password
    await here(join("changing"))
    for (const round of four) {
      const tokens = await here(
        Effect.all([session("changing", { password: current }), session("changing", { password: current })]),
      )
      const words = tokens.map((_, i) => `changed password ${round} ${i}`)
      const results = await race([
        ...tokens.map(
          (token, i): Move => ({
            do: "change password",
            session: Redacted.value(token),
            current,
            next: words[i] ?? "",
          }),
        ),
        { do: "sign in", username: "changing", password: current, totp: null },
      ])
      expect(wins(results.slice(0, 2))).toBe(1)
      const winner = results.indexOf("ok")
      current = words[winner] ?? ""
      const state = await here(Effect.all(tokens.map(alive)))
      expect(state.map((result) => result === "ok")).toEqual([winner === 0, winner === 1])
      expect(await here(sessionsOf("changing"))).toBe(1)
    }
  })
})

const sessionsOf = (username: string) =>
  SqlClient.SqlClient.use((sql) =>
    Effect.map(
      sql`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.username = ${username}`,
      ({ length }) => length,
    ),
  )
