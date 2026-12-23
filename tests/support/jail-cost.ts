/**
 * `pnpm jail:cost`: what nsjail adds to a compile, and how many processes a compile needs. Compiles
 * the same program in both jails in turn, so a busy machine slows both alike. Needs a host that can
 * run nsjail.
 */

import { readFile } from "node:fs/promises"
import { cpus } from "node:os"
import { Effect } from "effect"
import { buildImage, programUnit, type Sandbox, startSandbox } from "./sandbox.ts"

const rounds = 40
const solution = await readFile(
  new URL(
    "../../courses/rust/rust-fundamentals/01-basics/03-arithmetic-and-fibonacci/05-fibonacci/solution/main.rs",
    import.meta.url,
  ),
  "utf8",
)

const time = async (sandbox: Sandbox, mode: "program" | "tests", round: number) => {
  const started = performance.now()
  // A comment makes every round new source. Nothing here is cached, but nothing should look cached either.
  const reply = await Effect.runPromise(sandbox.compile(programUnit(`${solution}// ${round}\n`, mode)))
  if (reply._tag !== "Compiled") throw new Error(JSON.stringify(reply))
  return performance.now() - started
}

const describe = (times: ReadonlyArray<number>) => {
  const sorted = [...times].sort((a, b) => a - b)
  return { median: Math.round(sorted[sorted.length >> 1] ?? 0), worst: Math.round(sorted.at(-1) ?? 0) }
}

await buildImage()
const [dev, nsjail] = await Promise.all([startSandbox("dev"), startSandbox("nsjail")])
try {
  process.stdout.write(`${rounds} rounds each, ${cpus().length} CPUs (${cpus()[0]?.model})\n`)
  for (const mode of ["program", "tests"] as const) {
    const times = { dev: [] as Array<number>, nsjail: [] as Array<number> }
    // The first compile of a container reads the toolchain from disk.
    const first = { dev: await time(dev, mode, -1), nsjail: await time(nsjail, mode, -1) }
    for (let round = 0; round < rounds; round++) {
      times.dev.push(await time(dev, mode, round))
      times.nsjail.push(await time(nsjail, mode, round))
    }
    const [a, b] = [describe(times.dev), describe(times.nsjail)]
    process.stdout.write(
      `${mode}: dev ${a.median} ms (worst ${a.worst}, first ${Math.round(first.dev)}), ` +
        `nsjail ${b.median} ms (worst ${b.worst}, first ${Math.round(first.nsjail)}), ` +
        `nsjail adds ${b.median - a.median} ms\n`,
    )
  }
} finally {
  await Promise.all([dev.stop(), nsjail.stop()])
}
