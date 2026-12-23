import { describe, expect, it } from "vitest"
import * as contracts from "../src/server/contracts.ts"
import { technologyClientIds } from "../src/technologies.client.ts"
import { technologies } from "../src/technologies.ts"

const all = Object.entries(contracts).flatMap(([name, value]) =>
  typeof value === "object" && "capability" in value ? [[name, value] as const] : [],
)

describe("contracts", () => {
  it("each name themselves and a capability this phase grants", () => {
    expect(all.length).toBeGreaterThan(5)
    for (const [name, value] of all) {
      expect(value.name).toBe(name)
      expect(["learn", "compile", "public"]).toContain(value.capability)
    }
  })

  it("open to everybody only what the design calls public", () => {
    const open = all.filter(([, { capability }]) => capability === "public").map(([name]) => name)
    expect(open).toEqual(["GetCourse", "GetCredits"])
  })
})

describe("technology registries", () => {
  it("list the same technologies for the server and the browser", () => {
    expect([...technologyClientIds].sort()).toEqual(technologies.map(({ id }) => id).sort())
  })
})
