import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { openTypes } from "./types.ts"

const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "")

/** A file for each mistake, beside code that is as it should be. They exist for the compiler only. */
const example = (text: string) =>
  `import { Data } from "effect"
class Lost extends Data.TaggedError("Lost") {}
class Late extends Data.TaggedError("Late") {}
declare const failure: Lost | Late
declare const say: (text: string) => void
${text}
export {}
`
const examples = {
  "tools/example-switch.ts": example(`switch (failure._tag) {
  case "Lost":
    say("lost")
}`),
  "tools/example-switch-fine.ts": example(`switch (failure._tag) {
  case "Lost":
    say("lost")
    break
  case "Late":
    say("late")
}
switch (failure._tag) {
  case "Late":
    say("late")
    break
  default:
    say("something else")
}
switch (process.argv[2]) {
  case "help":
    say("help")
}`),
}
type Example = keyof typeof examples

const isExample = (path: string) => path.startsWith("tools/example-")
const { findings, close } = openTypes(root, examples)
let everywhere: ReadonlyArray<string> = []
// Nearly all of the work is here: the compiler reads the whole workspace once.
beforeAll(() => {
  everywhere = findings((path) => !isExample(path) && !path.endsWith(".gen.ts"))
}, 60_000)
afterAll(close)

describe("types", () => {
  it("the workspace misses no case", () => {
    expect(everywhere).toEqual([])
  })

  it.each<[Example, string]>([["tools/example-switch.ts", '6: this switch has no case for "Late"']])(
    "%s is refused",
    (path, words) => {
      expect(findings((one) => one === path)).toEqual([expect.stringContaining(`${path}:${words}`)])
    },
  )

  it.each<Example>(["tools/example-switch-fine.ts"])("%s is fine", (path) => {
    expect(findings((one) => one === path)).toEqual([])
  })
})
