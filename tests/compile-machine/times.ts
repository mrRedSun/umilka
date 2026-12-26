/**
 * How long a Run and a Check take on the compile service at COMPILER_URL, from request to reply, one after the
 * other: `node tests/compile-machine/times.ts <label> <rounds>`. measure.sh starts it.
 */
import { readFile } from "node:fs/promises"
import { makeCompileClient } from "@workspace/content/compile-client"
import { Effect, Redacted } from "effect"
import { programUnit } from "../support/sandbox.ts"

const [label = "", rounds = "1"] = process.argv.slice(2)
const { COMPILER_URL: url = "", COMPILER_TOKEN: token = "" } = process.env
const solution = await readFile(
  new URL(
    "../../courses/rust/rust-fundamentals/01-basics/03-arithmetic-and-fibonacci/05-fibonacci/solution/main.rs",
    import.meta.url,
  ),
  "utf8",
)
const client = await Effect.runPromise(makeCompileClient({ url, token: Redacted.make(token) }))

for (const [name, mode] of [
  ["Run", "program"],
  ["Check", "tests"],
] as const) {
  const times: Array<number> = []
  for (let round = 0; round < Number(rounds); round++) {
    const started = performance.now()
    const reply = await Effect.runPromise(client.compile(programUnit(`${solution}// ${round}\n`, mode)))
    if (reply._tag !== "Compiled") throw new Error(JSON.stringify(reply))
    times.push(Math.round(performance.now() - started))
  }
  times.sort((a, b) => a - b)
  process.stdout.write(`${label}: ${name} median ${times[times.length >> 1]} ms, worst ${times.at(-1)} ms\n`)
}
