/** Every capability against everyone who could ask for it. What each call needs is in tests/e2e/auth-matrix.test.ts. */
import { describe, expect, it } from "@effect/vitest"
import { Auth, type Capability } from "@workspace/app"
import { Effect, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { join, makeAccounts, owner } from "./accounts-support.ts"
import { makeApp } from "./support.ts"

/** Adding a capability without saying who has it does not compile. */
const capabilities: Readonly<Record<Capability, true>> = { learn: true, compile: true, account: true, admin: true }
const every = Object.keys(capabilities).filter((name): name is Capability => name in capabilities)

const answers = (session: Option.Option<Redacted.Redacted<string>>) =>
  Effect.gen(function* () {
    const auth = yield* Auth
    const found: Record<string, string> = {}
    for (const capability of every) {
      found[capability] = yield* Effect.match(auth.authorize(session, capability), {
        onFailure: (error) => (error._tag === "Forbidden" ? `Forbidden, needs ${error.need}` : error._tag),
        onSuccess: (granted) => (granted.capability === capability ? "granted" : "granted something else"),
      })
    }
    return found
  })

const nobody = {
  learn: "Unauthenticated",
  compile: "Unauthenticated",
  account: "Unauthenticated",
  admin: "Unauthenticated",
}
const user = { learn: "granted", compile: "granted", account: "granted", admin: "Forbidden, needs admin" }

describe.each([true, false])("with accounts, when admins need single sign-on: %s", (adminRequireSso) => {
  it.effect("grants each what they may do", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const ask = (token: Redacted.Redacted<string>) => answers(Option.some(token))
      expect(yield* answers(Option.none())).toEqual(nobody)
      expect(yield* ask(Redacted.make(""))).toEqual(nobody)
      expect(yield* ask(Redacted.make("t".repeat(43)))).toEqual(nobody)

      const learner = yield* join("learner")
      // No link makes an admin with a password where they could do nothing: made one afterwards.
      const admin = yield* join("admin")
      yield* sql`UPDATE users SET role = 'admin' WHERE username = 'admin'`
      const seenAs = Effect.map(
        Auth.use((auth) => auth.whoami(Option.some(admin))),
        Option.map((visitor) => visitor.admin),
      )
      expect(yield* ask(learner)).toEqual(user)
      const admits = { ...user, admin: "granted" }
      expect(yield* ask(admin)).toEqual(adminRequireSso ? { ...user, admin: "Forbidden, needs admin-sso" } : admits)
      expect(yield* seenAs).toEqual(Option.some(adminRequireSso ? "needs-sso" : "yes"))
      yield* sql`UPDATE sessions SET method = 'oidc'`
      expect(yield* seenAs).toEqual(Option.some("yes"))
      expect(yield* ask(admin)).toEqual(admits)
      expect(yield* ask(learner)).toEqual(user)

      // From the next call on, whatever the session was before.
      yield* sql`UPDATE users SET role = 'user' WHERE username = 'admin'`
      expect(yield* ask(admin)).toEqual(user)
      yield* owner((o) => o.setDisabled("admin", true))
      expect(yield* ask(admin)).toEqual(nobody)
      yield* TestClock.adjust("30 days")
      expect(yield* ask(learner)).toEqual(nobody)
    }).pipe(Effect.provide(makeAccounts({ adminRequireSso }))),
  )
})

it.effect("the development learner may learn and compile, with any cookie or none", () =>
  Effect.gen(function* () {
    const dev = { ...user, account: "Forbidden, needs account" }
    expect(yield* answers(Option.none())).toEqual(dev)
    expect(yield* answers(Option.some(Redacted.make("anything")))).toEqual(dev)
  }).pipe(Effect.provide(makeApp({}))),
)
