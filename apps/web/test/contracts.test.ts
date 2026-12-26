import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import * as changesContract from "../src/server/changes-contract.ts"
import * as mostContracts from "../src/server/contracts.ts"
import * as feedbackContract from "../src/server/feedback-contract.ts"
import { technologyClientIds } from "../src/technologies.client.ts"
import { parserIds } from "../src/technologies.server.ts"
import { technologies } from "../src/technologies.ts"

const all = Object.entries({ ...mostContracts, ...feedbackContract, ...changesContract }).flatMap(([name, value]) =>
  typeof value === "object" && "capability" in value ? [[name, value] as const] : [],
)

describe("contracts", () => {
  it("each name themselves and a capability somebody has", () => {
    expect(all.length).toBeGreaterThan(5)
    for (const [name, value] of all) {
      expect(value.name).toBe(name)
      expect(["learn", "compile", "account", "admin", "public"]).toContain(value.capability)
    }
  })

  it("open to everybody only what the design calls public", () => {
    const open = all.filter(([, { capability }]) => capability === "public").map(([name]) => name)
    expect(open.sort()).toEqual(
      [
        "GetChanges",
        "GetCourse",
        "GetCourses",
        "GetCredits",
        "GetVisitor",
        "SignIn",
        "SignOut",
        "InspectLink",
        "CreateAccount",
        "ResetPassword",
        "BeginSignOn",
        "BeginAccount",
      ].sort(),
    )
  })
})

describe("server functions", () => {
  it("decode and authorize with the same contract, one each", () => {
    const text = [
      "functions.ts",
      "account-functions.ts",
      "admin-functions.ts",
      "feedback-functions.ts",
      "changes-functions.ts",
    ]
      .map((file) => readFileSync(new URL(`../src/server/${file}`, import.meta.url), "utf8"))
      .join("\n")
    const functions = [
      ...text.matchAll(
        /= createServerFn\((.*?)\)\s*\.validator\(decodeInput\((\w+)\)\)\s*\.handler\(\s*serve\w*\((\w+),/g,
      ),
    ]
    expect(functions).toHaveLength(text.split("createServerFn(").length - 1)
    expect(
      functions.filter(([, method, decoded, served]) => method !== '{ method: "POST" }' || decoded !== served),
    ).toEqual([])
    expect(functions.map(([, , name]) => name).sort()).toEqual(all.map(([name]) => name).sort())
  })
})

describe("technology registries", () => {
  it("list the same technologies for the server and the browser", () => {
    const ids = technologies.map(({ id }) => id).sort()
    expect([...technologyClientIds].sort()).toEqual(ids)
    expect([...parserIds].sort()).toEqual(ids)
  })
})
