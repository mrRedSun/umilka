/** The words of the `feedback` command. The command as a program: packages/infra/test/feedback-command.test.ts. */
import { describe, expect, it } from "vitest"
import { asJson, forTerminal, parseCommand, usage } from "../scripts/feedback-words.ts"

describe("parseCommand", () => {
  it("knows its commands", () => {
    const parsed = (words: string) => parseCommand(words.split(" "))
    expect(parsed("list")).toEqual({ _tag: "List", open: "only", courseId: null, json: false })
    expect(parsed("list --json --course a-course --all")).toEqual({
      ...{ _tag: "List", open: "and-done", courseId: "a-course", json: true },
    })
    expect(parsed("show #12")).toEqual({ _tag: "Show", id: 12 })
    expect(parsed("done 12 13 12")).toEqual({ _tag: "Done", ids: [12, 13], note: null })
    expect(parsed("done 12 --note fixed in #170")).toEqual({ _tag: "Done", ids: [12], note: "fixed in #170" })
    expect(parsed("reopen 12")).toEqual({ _tag: "Reopen", ids: [12] })
    expect(parsed("--help")).toEqual({ _tag: "Help" })
    expect(parseCommand([])).toEqual({ _tag: "Help" })
  })

  it("says all of them in its help", () => {
    for (const word of ["list", "--all", "--course", "--json", "show", "done", "--note", "reopen"]) {
      expect(usage).toContain(word)
    }
  })

  it.each([
    ["remove 1", "There is no command remove."],
    ["list --everything", "list does not know --everything."],
    ["list --course", "--course needs the id of a course"],
    ["list --course ../x", "--course needs the id of a course"],
    ["show", "Which feedback?"],
    ["show 1 2", "show takes one number."],
    ["done one", "Not the number of any feedback: one"],
    ["done 0", "Not the number of any feedback: 0"],
    ["done 1 --note", "A # begins a comment in the shell"],
    ["done --note words", "Which feedback?"],
    ["reopen", "Which feedback?"],
  ])("does not take: %s", (words, why) => {
    expect(parseCommand(words.split(" "))).toEqual({ _tag: "NotUnderstood", why: expect.stringContaining(why) })
  })
})

describe("what is printed", () => {
  it("shows what a terminal would act on, and leaves words, tabs and lines alone", () => {
    expect(forTerminal("\u001b[2J\u0007\u007f\u009b\r|\u202e\u2066\u200b\u{e0041}|\ud800")).toBe(
      "\\u001b[2J\\u0007\\u007f\\u009b\\u000d|\\u202e\\u2066\\u200b\\udb40\\udc41|\\ud800",
    )
    const plain = "Zażółć\tgęślą\n👩‍💻 日本語 שלום é"
    expect(forTerminal(plain)).toBe(plain)
  })

  it("keeps every character in JSON", () => {
    const text = [...Array(0x2100).keys()].map((code) => String.fromCharCode(code)).join("")
    const printed = asJson({ text })
    expect(printed).not.toMatch(/(?!\n)[\p{Cc}\u202a-\u202e]/u)
    expect(JSON.parse(printed)).toEqual({ text })
  })
})
