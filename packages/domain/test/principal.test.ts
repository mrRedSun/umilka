import { describe, expect, it } from "@effect/vitest"
import { Principal, UserId } from "../src/index.ts"

const principal = (role: "admin" | "user", method: "password" | "oidc") =>
  new Principal({
    userId: UserId.make("01ARZ3NDEKTSV4RRFFQ69G5FAV"),
    username: "learner",
    displayName: "A learner",
    role,
    method,
  })

describe("Principal", () => {
  it.each([
    ["admin", "oidc", true, true],
    ["admin", "oidc", false, true],
    ["admin", "password", true, false],
    ["admin", "password", false, true],
    ["user", "oidc", true, false],
    ["user", "oidc", false, false],
    ["user", "password", true, false],
    ["user", "password", false, false],
  ] as const)("%s signed in with %s, SSO required %s: admin %s", (role, method, requireSso, allowed) => {
    expect(principal(role, method).canAdmin(requireSso)).toBe(allowed)
  })

  it("exposes only display fields to a page", () => {
    const admin = principal("admin", "oidc")
    expect(admin.toPublic()).toEqual({ username: "learner", displayName: "A learner", isAdminRole: true })
    // Private fields: serializing or logging one by accident shows nothing.
    expect(JSON.stringify(admin)).toBe("{}")
  })
})
