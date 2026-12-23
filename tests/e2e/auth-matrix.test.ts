/**
 * Who may do what, over HTTP, for every server function in the build and every route in the route
 * tree. Both lists are read from there, so one that is missing here fails the test. The capabilities
 * no page has yet are in packages/infra/test/auth.test.ts.
 */
import { describe, expect, it } from "vitest"
import { getRouter } from "../../apps/web/src/router.tsx"
import * as contracts from "../../apps/web/src/server/contracts.ts"
import { password, seed, sessionCookie, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { bodyOf, own, raw, serverFunctions } from "./raw.ts"

type ContractName = {
  [K in keyof typeof contracts]: (typeof contracts)[K] extends { readonly capability: string } ? K : never
}[keyof typeof contracts]

const course = { courseId: "rust-fundamentals" }
const exercise = { ...course, stepId: "two-lines" }
const files = { "main.rs": "fn main() {}\n" }
/** No account has it, so an admin's call about it changes nothing. */
const nobody = "01ARZ3NDEKTSV4RRFFQ69G9999"
/** One input for each that its contract takes. A new contract does not compile without one. */
const inputs: Readonly<Record<ContractName, unknown>> = {
  GetCourses: {},
  GetCourse: course,
  GetCredits: {},
  GetLesson: { ...course, lessonId: "types-and-values" },
  RecordEvidence: { ...course, stepId: "hello-world", evidence: { _tag: "Continue" } },
  SaveDraft: { ...exercise, files },
  GetEditorSettings: {},
  SaveEditorSettings: { vimMode: true },
  CompileRun: { technology: "rust", files, mode: "program" },
  PrepareCheck: { ...exercise, files },
  GetVisitor: {},
  SignIn: { username: "nobody", password, totp: null },
  SignOut: {},
  InspectLink: { token: "t".repeat(43), purpose: "invite" },
  CreateAccount: { token: "t".repeat(43), purpose: "invite", username: "eve", displayName: "Eve", password },
  ResetPassword: { token: "t".repeat(43), password },
  GetAccount: {},
  ChangePassword: { current: "wrong password", next: password },
  SignOutOthers: {},
  BeginTotp: {},
  ConfirmTotp: { code: "000000" },
  DisableTotp: { code: "000000" },
  GetAccounts: {},
  CreateInvite: { role: "user" },
  CreateReset: { userId: nobody },
  SetDisabled: { userId: nobody, disabled: false },
  BeginSso: { intent: "sign-in", to: null },
  BeginSsoLink: {},
  GetIdentities: {},
  UnlinkIdentity: { issuer: "https://sso.example.org", subject: "nobody" },
}
const isContract = (name: string): name is ContractName => name in inputs
const all = Object.values(contracts).flatMap((contract) =>
  typeof contract === "object" && "capability" in contract && isContract(contract.name)
    ? [{ name: contract.name, capability: contract.capability }]
    : [],
)

/** What a page does with a visitor who has no session. */
type Status = 200 | 303 | 307 | 404
const pages: Readonly<Record<string, readonly [path: string, signedOut: Status, signedIn: Status]>> = {
  "/": ["/", 307, 200],
  "/credits": ["/credits", 200, 200],
  "/courses/$courseId": ["/courses/rust-fundamentals", 200, 200],
  "/learn/$courseId/$lessonId": ["/learn/rust-fundamentals/types-and-values", 307, 200],
  "/sign-in": ["/sign-in", 200, 307],
  "/setup": ["/setup", 200, 200],
  "/invite": ["/invite", 200, 200],
  "/reset": ["/reset", 200, 200],
  "/settings": ["/settings", 307, 200],
  // Signed in, it is there for admins only; the others find nothing.
  "/admin": ["/admin", 307, 404],
  // The provider's way back: without single sign-on, or without its cookie, back to the sign-in page.
  "/auth/sso": ["/auth/sso?code=x&state=y", 303, 303],
  "/api/artifacts/$artifactId": [`/api/artifacts/${"0".repeat(64)}`, 404, 404],
  "/api/diagrams/$asset": ["/api/diagrams/none.svg", 404, 404],
  "/licenses/$name": ["/licenses/OFL-1.1.txt", 200, 200],
}

const functions = serverFunctions()
const nameOf = (contract: string) => `${contract.charAt(0).toLowerCase()}${contract.slice(1)}`
const cookie = (token: string | null) => (token === null ? {} : { cookie: `${sessionCookie}=${token}` })

describe("this list", () => {
  it("has every server function of the build, each with one contract", () => {
    const listed = Object.keys(inputs).map(nameOf).sort()
    expect([...functions.keys()].sort()).toEqual(listed)
    const known = Object.values(contracts).flatMap((c) => (typeof c === "object" && "capability" in c ? [c.name] : []))
    expect(known.sort()).toEqual(Object.keys(inputs).sort())
  })

  it("has every route", () => {
    expect(Object.keys(getRouter().routesByPath).sort()).toEqual(Object.keys(pages).sort())
  })
})

describe("with accounts", () => {
  const app = useApp({ authMode: "accounts" })
  /** "refused", or whatever else came of it. */
  const ask = async (contract: ContractName, headers: Record<string, string>) => {
    const path = functions.get(nameOf(contract))
    if (path === undefined) throw new Error(`${contract} is not in the build`)
    const { status, body } = await raw(app, path, { method: "POST", headers, body: bodyOf(inputs[contract]) })
    if (status !== 200) return String(status)
    return body.includes('"Unauthenticated"') ? "refused" : body.includes('"Forbidden"') ? "forbidden" : "answered"
  }

  it("only a live session of an active account gets past what is public", async () => {
    const visitors = {
      "no session": null,
      "a made-up one": "t".repeat(43),
      "a broken one": "%00'; DROP TABLE users; --",
      expired: seed(app, "expired", { expiresIn: -1 }),
      disabled: seed(app, "disabled", { disabled: true }),
      user: seed(app, "user"),
      "admin with a password": seed(app, "admin", { role: "admin" }),
      "admin with single sign-on": seed(app, "sso-admin", { role: "admin", method: "oidc" }),
    }
    const wrong: Array<string> = []
    for (const [who, token] of Object.entries(visitors)) {
      const isIn = who === "user" || who.startsWith("admin")
      // Admins need single sign-on unless the server says otherwise, and this one does not.
      const mayAdmin = who === "admin with single sign-on"
      for (const { name, capability } of all) {
        // It ends the session the others need.
        if (name === "SignOut" && isIn) continue
        const answer = await ask(name, { ...own, ...cookie(token) })
        const expected =
          capability === "public"
            ? "answered"
            : !isIn
              ? "refused"
              : capability === "admin" && !mayAdmin
                ? "forbidden"
                : "answered"
        if (answer !== expected) wrong.push(`${who}, ${name}: ${answer}`)
      }
      for (const [pattern, [path, signedOut, signedIn]] of Object.entries(pages)) {
        const { status } = await raw(app, path, { headers: cookie(token) })
        // An admin without single sign-on is told how to get in.
        const forAdmins = pattern === "/admin" && who.startsWith("admin") ? 200 : signedIn
        if (status !== (isIn ? forAdmins : signedOut)) wrong.push(`${who}, ${pattern}: ${status}`)
      }
    }
    expect(wrong).toEqual([])
    expect(withDatabase(app, (db) => db.prepare("SELECT count(*) AS n FROM users").get())).toEqual({ n: 5 })
  })

  it("no call is taken from another site, from a form, or for another learner", async () => {
    const token = seed(app, "ada")
    const session = cookie(token)
    const wrong: Array<string> = []
    const { "x-umilka-request": _, ...noHeader } = own
    for (const { name, capability } of all) {
      for (const [what, headers] of Object.entries({
        "no header": noHeader,
        "another site": { ...own, "sec-fetch-site": "cross-site" },
        "a sibling site": { ...own, "sec-fetch-site": "same-site" },
        "another origin": {
          "content-type": "application/json",
          "x-umilka-request": "1",
          origin: "https://evil.example",
        },
      })) {
        const answer = await ask(name, { ...headers, ...session })
        if (answer !== "403") wrong.push(`${what}, ${name}: ${answer}`)
      }
      if (capability === "public") continue
      // Ada is no admin: an admin call is refused for that before anything else is looked at.
      const other = await ask(name, { ...own, ...session, "x-umilka-learner": "bob" })
      if (other !== (capability === "admin" ? "forbidden" : "refused"))
        wrong.push(`a page made for bob, ${name}: ${other}`)
      const same = await ask(name, { ...own, ...session, "x-umilka-learner": "ada" })
      if (same !== (capability === "admin" ? "forbidden" : "answered"))
        wrong.push(`a page made for ada, ${name}: ${same}`)
    }
    expect(wrong).toEqual([])
  })

  it("input that is malformed, oversized or more than was asked for is refused and not repeated", async () => {
    const session = cookie(seed(app, "ada"))
    const post = async (name: ContractName, body: string) => {
      const { status, body: text } = await raw(app, functions.get(nameOf(name)) ?? "", {
        ...{ method: "POST", body, headers: { ...own, ...session } },
      })
      return [status, text]
    }
    const signIn = { username: "ada", password, totp: null }
    const account = { token: "t".repeat(43), purpose: "invite", username: "eve", displayName: "Eve", password }
    const bad: ReadonlyArray<readonly [ContractName, unknown]> = [
      ["SignIn", { ...signIn, password: "x".repeat(257) }],
      ["SignIn", { ...signIn, username: "x".repeat(257) }],
      ["SignIn", { ...signIn, totp: "1".repeat(17) }],
      ["SignIn", { ...signIn, username: { $ne: "" } }],
      ["SignIn", { ...signIn, role: "admin" }],
      ["SignIn", { username: "ada" }],
      ["CreateAccount", { ...account, password: "short" }],
      ["CreateAccount", { ...account, username: "Not A Name" }],
      ["CreateAccount", { ...account, displayName: "a\u202eb" }],
      ["CreateAccount", { ...account, purpose: "reset" }],
      ["CreateAccount", { ...account, role: "admin" }],
      ["CreateAccount", { ...account, token: "t".repeat(65) }],
      ["ChangePassword", { current: password, next: "short" }],
      ["InspectLink", { token: "t", purpose: "admin" }],
    ]
    for (const [name, input] of bad) expect(await post(name, bodyOf(input))).toEqual([400, "Bad request"])
    for (const body of ["", "{", "null", "[]", '{"data":{}}']) {
      expect(await post("SignIn", body)).toEqual([400, "Bad request"])
    }
    expect((await post("SignIn", "x".repeat(1024 * 1024 + 1)))[0]).toBe(413)
  })
})

describe("with the development learner", () => {
  const app = useApp()

  it("there is one learner for everybody, and nothing about accounts exists", async () => {
    for (const { name, capability } of all) {
      const path = functions.get(nameOf(name)) ?? ""
      const { status, body } = await raw(app, path, { method: "POST", headers: own, body: bodyOf(inputs[name]) })
      expect(status, name).toBe(200)
      const about =
        capability === "account" || capability === "admin"
          ? "Forbidden"
          : /^(SignIn|SignOut|InspectLink|CreateAccount|ResetPassword|BeginSso)$/.test(name)
            ? "NotFound"
            : null
      expect(body.includes('"Unauthenticated"'), name).toBe(false)
      if (about !== null) expect(body, name).toContain(`"${about}"`)
    }
    for (const path of ["/sign-in", "/setup", "/invite", "/reset", "/admin"]) {
      expect((await raw(app, path)).status, path).toBe(404)
    }
    expect((await raw(app, "/")).body).not.toContain("/sign-in")
    const settings = await raw(app, "/settings")
    expect(settings.status).toBe(200)
    expect(settings.body).toContain("Vim mode")
    expect(settings.body).not.toContain("Password")
  })
})
