import { Option, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { DisplayName, NewPassword, parseUsername } from "../src/index.ts"

describe("a username", () => {
  it.each([
    ["ada", "ada"],
    ["  Ada.L-1_x ", "ada.l-1_x"],
    ["dev-learner", "dev-learner"],
    ["a".repeat(32), "a".repeat(32)],
  ])("%s is %s", (typed, name) => {
    expect(parseUsername(typed)).toEqual(Option.some(name))
  })

  it.each([
    "",
    "a",
    "a".repeat(33),
    "-ada",
    "a b",
    "ada@example.org",
    "адa",
    "ada\n;",
    " ".repeat(200),
    "x".repeat(1e6),
  ])("%s is none", (typed) => {
    expect(parseUsername(typed)).toEqual(Option.none())
  })
})

describe("a display name", () => {
  it.each(["Ada", "Ада Лавлейс", "李", "O'Neill, J.", "😀".repeat(64)])("may be %s", (name) => {
    expect(Schema.is(DisplayName)(name)).toBe(true)
  })
  it.each(["", " Ada", "Ada ", "A\nB", "A\u202eB", "x".repeat(65), "\u0000"])("may not be %j", (name) => {
    expect(Schema.is(DisplayName)(name)).toBe(false)
  })
})

it("a password has 10 to 256 characters and no other rule", () => {
  const ok = [0, 9, 10, 256, 257].map((length) => Schema.is(NewPassword)(" ".repeat(length)))
  expect(ok).toEqual([false, false, true, true, false])
})
