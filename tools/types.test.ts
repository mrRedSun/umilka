import { globSync, readFileSync } from "node:fs"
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
  "tools/example-export.ts":
    "export const twice = (x: number) => x * 2\nexport function half(x: number) { return x / 2 }\n",
  "tools/example-export-fine.ts": "export const twice = (x: number): number => x * 2\nexport const two = twice(1)\n",
}
const any = {
  declaration: "export const all: ReadonlyArray<string> = JSON.parse('[]')\n",
  return: "export const all = (): ReadonlyArray<string> => {\n  return JSON.parse('[]')\n}\n",
  body: "export const all = (): ReadonlyArray<string> => JSON.parse('[]')\n",
  argument: "export const all = Number.parseInt(JSON.parse('1'), 10)\n",
}
type Example = keyof typeof examples

const isExample = (path: string) => path.includes("/example-")
const entries = globSync("packages/*/package.json", { cwd: root }).flatMap((manifest) => {
  const { exports }: { exports: Readonly<Record<string, string>> } = JSON.parse(
    readFileSync(`${root}/${manifest}`, "utf8"),
  )
  return Object.values(exports).map((path) => manifest.replace("package.json", path.replace("./", "")))
})

const { findings, close } = openTypes(root, {
  ...examples,
  ...Object.fromEntries(Object.entries(any).map(([name, text]) => [`packages/domain/src/example-${name}.ts`, text])),
  "packages/domain/src/example-open.ts":
    "export const all: unknown = JSON.parse('[]')\nexport const same = [1].concat(1)\n",
  "tools/example-any.ts": any.declaration,
})
let everywhere: ReadonlyArray<string> = []
// Nearly all of the work is here: the compiler reads the whole workspace once.
beforeAll(() => {
  everywhere = findings((path) => !isExample(path) && !path.endsWith(".gen.ts"), entries)
}, 60_000)
afterAll(close)

describe("types", () => {
  it("the workspace drops no promise, misses no case, claims no type for any and says what its packages return", () => {
    expect(everywhere).toEqual([])
  })

  it("reads what every package exports", () => {
    expect(entries).toContain("packages/runner/src/worker.ts")
  })

  it.each<[Example, string]>([
    ["tools/example-switch.ts", '7: this switch has no case for "Late"'],
    ["tools/example-lost.ts", "7: nobody waits for this promise"],
    ["tools/example-lost-later.ts", "7: nobody waits for this promise"],
    ["tools/example-condition.ts", "7: a promise is always true"],
    ["tools/example-callback.ts", "7: whoever calls this drops its promise"],
  ])("%s is refused", (path, words) => {
    expect(findings((one) => one === path, [])).toEqual([expect.stringContaining(`${path}:${words}`)])
  })

  it.each<Example>(["tools/example-switch-fine.ts", "tools/example-kept.ts", "tools/example-callback-fine.ts"])(
    "%s is fine",
    (path) => {
      expect(findings((one) => one === path, [])).toEqual([])
    },
  )

  it.each(Object.keys(any))("a type claimed for any, in a %s, is refused in what ships", (name) => {
    const path = `packages/domain/src/example-${name}.ts`
    expect(findings((one) => one === path, [])).toEqual([expect.stringContaining("this is `any`")])
  })

  it.each(["packages/domain/src/example-open.ts", "tools/example-any.ts"])("%s may take any", (path) => {
    expect(findings((one) => one === path, [])).toEqual([])
  })

  it("an exported function says what it returns", () => {
    const none = () => false
    expect(findings(none, ["tools/example-export.ts"])).toEqual([
      expect.stringContaining("tools/example-export.ts:1: twice leaves its package"),
      expect.stringContaining("tools/example-export.ts:2: half leaves its package"),
    ])
    expect(findings(none, ["tools/example-export-fine.ts"])).toEqual([])
  })
})
