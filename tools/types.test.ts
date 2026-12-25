import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { openTypes } from "./types.ts"

const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "")

/** A file for each mistake, beside code that is as it should be. They exist for the compiler only. */
const example = (text: string) =>
  `import { Data, Effect } from "effect"
class Lost extends Data.TaggedError("Lost") {}
class Late extends Data.TaggedError("Late") {}
declare const failure: Lost | Late
declare const work: () => Promise<number>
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
  "tools/example-lost.ts": example("Effect.runPromise(Effect.succeed(1))"),
  "tools/example-lost-later.ts": example("work().then(() => say('done')).finally(() => say('over'))"),
  "tools/example-kept.ts": example(`await work()
void work()
work().catch(() => say("failed"))
work().then(() => say("done"), () => say("failed")).finally(() => say("over"))`),
  "tools/example-condition.ts": example("if (work()) say('always')"),
  "tools/example-callback.ts": example("setTimeout(async () => say(String(await work())), 1)"),
  "tools/example-callback-fine.ts": example("export const all = [1, 2].map(async (one) => one + (await work()))"),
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
  it("the workspace drops no promise and misses no case", () => {
    expect(everywhere).toEqual([])
  })

  it.each<[Example, string]>([
    ["tools/example-switch.ts", '7: this switch has no case for "Late"'],
    ["tools/example-lost.ts", "7: nobody waits for this promise"],
    ["tools/example-lost-later.ts", "7: nobody waits for this promise"],
    ["tools/example-condition.ts", "7: a promise is always true"],
    ["tools/example-callback.ts", "7: whoever calls this drops its promise"],
  ])("%s is refused", (path, words) => {
    expect(findings((one) => one === path)).toEqual([expect.stringContaining(`${path}:${words}`)])
  })

  it.each<Example>(["tools/example-switch-fine.ts", "tools/example-kept.ts", "tools/example-callback-fine.ts"])(
    "%s is fine",
    (path) => {
      expect(findings((one) => one === path)).toEqual([])
    },
  )
})
