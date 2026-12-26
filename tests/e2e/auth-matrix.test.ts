/**
 * Who may do what, over HTTP, for every server function in the build and every route in the route
 * tree. Both lists are read from there, so one that is missing here fails the test. An admin needs
 * single sign-on here, as in production.
 */
import { afterAll, describe, expect, it } from "vitest"
import { getRouter } from "../../apps/web/src/router.tsx"
import * as changesContract from "../../apps/web/src/server/changes-contract.ts"
import * as mostContracts from "../../apps/web/src/server/contracts.ts"
import * as feedbackContract from "../../apps/web/src/server/feedback-contract.ts"
import { client, startIssuer } from "../../packages/infra/test/issuer.ts"
import { password, seed, sessionCookie, withDatabase } from "./accounts.ts"
import { type TestApp, useApp } from "./app.ts"
import { bodyOf, own, raw, serverFunctions } from "./raw.ts"

const contracts = { ...mostContracts, ...feedbackContract, ...changesContract }
type ContractName = {
  [K in keyof typeof contracts]: (typeof contracts)[K] extends { readonly capability: string } ? K : never
}[keyof typeof contracts]

const course = { courseId: "rust-fundamentals" }
const exercise = { ...course, stepId: "two-lines" }
const files = { "main.rs": "fn main() {}\n" }
const feedback = {
  ...{ ...course, stepId: "hello-world", text: "It is not clear.", screen: null },
  browser: { userAgent: "A browser", width: 1440, height: 900, theme: "light", vimMode: false },
}
/** One input for each that its contract takes. A new contract does not compile without one. */
const inputs: Readonly<Record<ContractName, unknown>> = {
  GetHome: {},
  GetContents: {},
  GetCourses: {},
  GetCourse: course,
  JoinCourse: course,
  LeaveCourse: course,
  GetCredits: {},
  GetChanges: {},
  GetLesson: { ...course, lessonId: "types-and-values" },
  RecordEvidence: { ...course, stepId: "hello-world", evidence: { _tag: "Continue" } },
  SaveDraft: { ...exercise, files },
  GetEditorSettings: {},
  SaveEditorSettings: { vimMode: true },
  CompileRun: { technology: "rust", files, mode: "program" },
  PrepareCheck: { ...exercise, files },
  SendFeedback: feedback,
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
  BeginSignOn: { to: "/" },
  BeginAccount: { token: "t".repeat(43), purpose: "invite", username: "eve", displayName: "Eve" },
  BeginLink: {},
  Unlink: { provider: "https://sso.example.org/", subject: "nobody" },
  GetUsers: { after: null, search: "a" },
  GetLearner: { userId: "0".repeat(26) },
  GetCourseReports: {},
  GetCourseLearners: { ...course, after: null },
  GetInvites: {},
  GetAuditLog: { before: null, user: "admin", action: "sign-in" },
  CreateInvite: { role: "user" },
  RevokeInvite: { id: "0".repeat(64) },
  CreateReset: { userId: "0".repeat(26) },
  RemoveTotp: { userId: "0".repeat(26) },
  SetDisabled: { userId: "0".repeat(26), disabled: true },
  SetRole: { userId: "0".repeat(26), role: "admin" },
}
const isContract = (name: string): name is ContractName => name in inputs
const all = Object.values(contracts).flatMap((contract) =>
  typeof contract === "object" && "capability" in contract && isContract(contract.name)
    ? [{ name: contract.name, capability: contract.capability }]
    : [],
)

type Status = 200 | 303 | 307 | 404
/** What a page answers. Admins are listed only where they differ from a learner. */
const pages: Readonly<
  Record<
    string,
    readonly [path: string, signedOut: Status, signedIn: Status, adminWithPassword?: Status, adminWithSso?: Status]
  >
> = {
  "/": ["/", 307, 200],
  "/changes": ["/changes", 200, 200],
  "/credits": ["/credits", 200, 200],
  "/courses": ["/courses", 200, 200],
  "/courses/$courseId": ["/courses/rust-fundamentals", 200, 200],
  "/learn/$courseId/$lessonId": ["/learn/rust-fundamentals/types-and-values", 307, 200],
  "/sign-in": ["/sign-in", 200, 307],
  "/setup": ["/setup", 200, 200],
  "/invite": ["/invite", 200, 200],
  "/reset": ["/reset", 200, 200],
  "/settings": ["/settings", 307, 200],
  "/api/artifacts/$artifactId": [`/api/artifacts/${"0".repeat(64)}`, 404, 404],
  "/api/diagrams/$asset": ["/api/diagrams/none.svg", 404, 404],
  "/licenses/$name": ["/licenses/OFL-1.1-Mona-Sans.txt", 200, 200],
  "/api/oidc/callback": ["/api/oidc/callback?code=made-up&state=made-up", 303, 303],
  "/admin": ["/admin", 307, 404, 200, 307],
  "/admin/users": ["/admin/users", 307, 404, 307, 200],
  "/admin/users/$userId": ["/admin/users/{learner}", 307, 404, 307, 200],
  "/admin/courses": ["/admin/courses", 307, 404, 307, 200],
  "/admin/courses/$courseId": ["/admin/courses/rust-fundamentals", 307, 404, 307, 200],
  "/admin/invites": ["/admin/invites", 307, 404, 307, 200],
  "/admin/audit": ["/admin/audit", 307, 404, 307, 200],
}

/** A page about one account gets one that is there. */
const idOf = (app: TestApp, username: string): string =>
  String(withDatabase(app, (db) => db.prepare("SELECT id FROM users WHERE username = ?").get(username))?.id)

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

const issuer = await startIssuer()
afterAll(() => issuer.stop())

describe("with accounts", () => {
  const app = useApp({
    authMode: "accounts",
    settings: { OIDC_ISSUER: issuer.url, OIDC_CLIENT_ID: client.id, OIDC_CLIENT_SECRET: client.secret },
  })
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
      "user with single sign-on": seed(app, "sso-user", { method: "oidc" }),
      "admin with a password": seed(app, "admin", { role: "admin" }),
      "admin with single sign-on": seed(app, "sso-admin", { role: "admin", method: "oidc" }),
    }
    /** An admin with a password may not link an identity either: it would make them one with single sign-on. */
    const linking = ["BeginLink", "Unlink"]
    const expected = (who: string, name: string, capability: string) => {
      if (capability === "public") return "answered"
      if (!/^(user|admin)/.test(who)) return "refused"
      if (who === "admin with a password") {
        return capability === "admin" || linking.includes(name) ? "forbidden" : "answered"
      }
      return capability === "admin" && who !== "admin with single sign-on" ? "forbidden" : "answered"
    }
    const wrong: Array<string> = []
    const learner = idOf(app, "user")
    for (const [who, token] of Object.entries(visitors)) {
      const isIn = /^(user|admin)/.test(who)
      for (const { name, capability } of all) {
        // It ends the session the others need.
        if (name === "SignOut" && isIn) continue
        const answer = await ask(name, { ...own, ...cookie(token) })
        if (answer !== expected(who, name, capability)) wrong.push(`${who}, ${name}: ${answer}`)
      }
      for (const [pattern, [path, signedOut, signedIn, password = signedIn, sso = signedIn]] of Object.entries(pages)) {
        const { status } = await raw(app, path.replace("{learner}", learner), { headers: cookie(token) })
        const admin = who === "admin with a password" ? password : who === "admin with single sign-on" ? sso : null
        if (status !== (admin ?? (isIn ? signedIn : signedOut))) wrong.push(`${who}, ${pattern}: ${status}`)
      }
    }
    expect(wrong).toEqual([])
    expect(withDatabase(app, (db) => db.prepare("SELECT count(*) AS n FROM users").get())).toEqual({ n: 6 })
  })

  it("no call is taken from another site, from a form, or for another learner", async () => {
    const token = seed(app, "ada", { role: "admin", method: "oidc" })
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
      const other = await ask(name, { ...own, ...session, "x-umilka-learner": "bob" })
      if (other !== "refused") wrong.push(`a page made for bob, ${name}: ${other}`)
      const same = await ask(name, { ...own, ...session, "x-umilka-learner": "ada" })
      if (same !== "answered") wrong.push(`a page made for ada, ${name}: ${same}`)
    }
    expect(wrong).toEqual([])
  })

  it("input that is malformed, oversized or more than was asked for is refused and not repeated", async () => {
    const session = cookie(seed(app, "ada", { role: "admin", method: "oidc" }))
    const post = async (name: ContractName, body: string) => {
      const { status, body: text } = await raw(app, functions.get(nameOf(name)) ?? "", {
        ...{ method: "POST", body, headers: { ...own, ...session } },
      })
      return [status, text]
    }
    const signIn = { username: "ada", password, totp: null }
    const account = { token: "t".repeat(43), purpose: "invite", username: "eve", displayName: "Eve", password }
    const typed = { _tag: "exercise", files: [{ path: "main.rs", text: "", leftOut: 0 }], open: "main.rs", last: null }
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
      ["BeginSignOn", { to: "/".repeat(1_001) }],
      ["BeginAccount", { token: "t".repeat(43), purpose: "reset", username: "eve", displayName: "Eve" }],
      ["CreateInvite", { role: "owner" }],
      ["RevokeInvite", { id: "0".repeat(63) }],
      ["SetDisabled", { userId: "ada", disabled: true }],
      ["SetRole", { userId: "0".repeat(26), role: "owner" }],
      ["SendFeedback", { ...feedback, text: "" }],
      ["SendFeedback", { ...feedback, text: " \n" }],
      ["SendFeedback", { ...feedback, text: "x".repeat(4_001) }],
      ["SendFeedback", { ...feedback, from: "bob" }],
      ["SendFeedback", { ...feedback, browser: { ...feedback.browser, userAgent: "x".repeat(401) } }],
      ["SendFeedback", { ...feedback, screen: { ...typed, files: [{ ...typed.files[0], text: "x".repeat(65_537) }] } }],
      ["SendFeedback", { ...feedback, screen: { ...typed, open: "../../etc/passwd" } }],
      ["GetUsers", { after: "x".repeat(65), search: null }],
      ["GetUsers", { after: null, search: "x".repeat(65) }],
      ["GetAuditLog", { before: 1.5, user: null, action: null }],
      ["GetAuditLog", { before: null, user: "x".repeat(65), action: null }],
      ["GetAuditLog", { before: null, user: null, action: "made-up" }],
    ]
    for (const [name, input] of bad) expect(await post(name, bodyOf(input))).toEqual([400, "Bad request"])
    for (const body of ["", "{", "null", "[]", '{"data":{}}']) {
      expect(await post("SignIn", body)).toEqual([400, "Bad request"])
    }
    expect((await post("SignIn", "x".repeat(1024 * 1024 + 1)))[0]).toBe(413)

    // It is well-formed and the course has no such step, or it is of another kind there.
    for (const input of [
      { ...feedback, stepId: "nowhere" },
      { ...feedback, courseId: "nowhere" },
      { ...feedback, screen: typed },
    ]) {
      expect(await post("SendFeedback", bodyOf(input))).toEqual([200, expect.stringContaining('"NotFound"')])
    }
    expect(withDatabase(app, (db) => db.prepare("SELECT count(*) AS n FROM feedback").get())).toEqual({ n: 0 })
  })
})

describe("where an admin needs no single sign-on", () => {
  const app = useApp({ authMode: "accounts" })

  it("a password is enough for an admin, and still nothing for a learner", async () => {
    const wrong: Array<string> = []
    const visitors = { user: seed(app, "user"), admin: seed(app, "admin", { role: "admin" }) }
    for (const [who, token] of Object.entries(visitors)) {
      const headers = cookie(token)
      for (const { name, capability } of all) {
        if (capability !== "admin") continue
        const path = functions.get(nameOf(name)) ?? ""
        const { body } = await raw(app, path, {
          ...{ method: "POST", headers: { ...own, ...headers }, body: bodyOf(inputs[name]) },
        })
        if (body.includes('"Forbidden"') !== (who === "user")) wrong.push(`${who}, ${name}: ${body}`)
      }
      const adminPages = Object.entries(pages).filter(([pattern]) => pattern.startsWith("/admin/"))
      for (const [, [to]] of adminPages) {
        const path = to.replace("{learner}", idOf(app, "user"))
        const { status } = await raw(app, path, { headers })
        if (status !== (who === "user" ? 404 : 200)) wrong.push(`${who}, ${path}: ${status}`)
      }
    }
    expect(wrong).toEqual([])
    // Without an issuer there is nothing to come back from.
    expect((await raw(app, "/api/oidc/callback?code=x&state=x")).status).toBe(404)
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
          : /^(SignIn|SignOut|InspectLink|CreateAccount|ResetPassword|BeginSignOn|BeginAccount)$/.test(name)
            ? "NotFound"
            : null
      expect(body.includes('"Unauthenticated"'), name).toBe(false)
      if (about !== null) expect(body, name).toContain(`"${about}"`)
    }
    const gone = ["/sign-in", "/setup", "/invite", "/reset", "/api/oidc/callback", "/admin", "/admin/users"]
    for (const path of [...gone, "/admin/courses", "/admin/courses/rust-fundamentals"]) {
      expect((await raw(app, path)).status, path).toBe(404)
    }
    expect((await raw(app, "/")).body).not.toContain("/sign-in")
    const settings = await raw(app, "/settings")
    expect(settings.status).toBe(200)
    expect(settings.body).toContain("Vim mode")
    expect(settings.body).not.toContain("Password")
  })
})
