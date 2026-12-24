/** The Rust harness, the profile and the service with the real compiler. */
import { ArtifactId, CheckId, type CheckSpec, type ExecOutcome, plannedChecks } from "@workspace/domain"
import { runPlannedChecks, type WasiExecutor } from "@workspace/runner"
import { makeNodeExecutor } from "@workspace/runner/node"
import { rust } from "@workspace/tech-rust"
import { Effect, Exit, Result, Scope } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { buildProbes, committedProbes } from "../support/fixtures.ts"
import { compileProgram, compileSource, jail, type Sandbox, sourceFiles, startSandbox } from "../support/sandbox.ts"

let sandbox: Sandbox
let executor: WasiExecutor
const scope = Effect.runSync(Scope.make())
beforeAll(async () => {
  executor = await Effect.runPromise(Scope.provide(makeNodeExecutor({ concurrency: 2 }), scope))
  sandbox = await startSandbox()
})
afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  await sandbox?.stop()
})

let programs = 0
const artifact = (wasm: Uint8Array) => {
  programs += 1
  return { id: ArtifactId.make(String(programs).padStart(64, "0")), bytes: new Uint8Array(wasm).buffer }
}
const exec = (wasm: Uint8Array, argv: ReadonlyArray<string> = ["main.wasm"]): Promise<ExecOutcome> =>
  Effect.runPromise(
    executor.exec(artifact(wasm), { argv, stdin: "", limits: { wallMs: 5_000, outputBytes: 64 * 1024 } }),
  )
const run = async (source: string) => exec(await compileProgram(sandbox, source))

const check = (id: string, source: string | null, over: Partial<CheckSpec> = {}): CheckSpec => ({
  ...{ id: CheckId.make(id), title: id, visibility: "visible", expect: { _tag: "Passes" }, wallMs: 1_000, source },
  ...over,
})
const plan = (main: string, checks: ReadonlyArray<CheckSpec>, more: Record<string, string> = {}) =>
  Result.getOrThrow(rust.harness.planCheck(sourceFiles({ "main.rs": main, ...more }), checks))

const grade = async (main: string, checks: ReadonlyArray<CheckSpec>, more?: Record<string, string>) => {
  const planned = plan(main, checks, more)
  const artifacts = []
  for (const unit of planned.units) {
    const reply = await Effect.runPromise(sandbox.compile(unit))
    if (reply._tag !== "Compiled") throw new Error(JSON.stringify(reply))
    artifacts.push(artifact(reply.wasm))
  }
  return Effect.runPromise(runPlannedChecks(rust, executor, plannedChecks(planned), artifacts))
}

describe("checks", () => {
  const main = `mod util;
static mut CALLS: u32 = 0;
fn next() -> u32 { unsafe { CALLS += 1; CALLS } }
fn half(n: u32) -> u32 { if n % 2 == 1 { panic!("odd: {n}") } n / 2 }
fn main() { println!("{}", util::twice(half(4))); }
// the learner's last line has no newline`
  const util = { "util.rs": "pub(crate) fn twice(n: u32) -> u32 { n * 2 }\n" }
  const header = "//! title: x\n//! visibility: visible\n"

  it("run alone, reach private items, and name the author's file and line when they fail", async () => {
    const results = await grade(
      main,
      [
        check("first", `${header}fn run() { assert_eq!(next(), 1) }\n`),
        check("second", `${header}fn run() { assert_eq!(next(), 1) }`),
        check("wrong", `${header}fn run() {\n    assert_eq!(half(8), 5, "half of 8");\n}\n`),
        check("nested", `${header}use util::twice;\nfn run() { assert_eq!(twice(2), 4) }\n`),
        check("panics", `${header}fn run() { half(3); }\n`, { expect: { _tag: "Panics", message: "odd: 3" } }),
        check("quits", `${header}fn run() { std::process::exit(0) }\n`),
        check("endless", `${header}fn run() { loop { std::hint::black_box(0); } }\n`, { wallMs: 300 }),
        check("prints", null, { expect: { _tag: "PrintsStdout", expected: "4\n" } }),
      ],
      util,
    )
    expect(results.map((result) => `${result.checkId} ${result.grade}`)).toEqual([
      ...["first passed", "second passed", "wrong failed", "nested passed", "panics passed", "quits failed"],
      ...["endless timed-out", "prints passed"],
    ])
    const [wrong] = results.filter((result) => result.checkId === "wrong")
    expect(wrong?.detail).toContain("panicked at checks/wrong.rs:4:5:")
    expect(wrong?.detail).toContain("half of 8")
    expect(wrong?.detail).not.toContain("RUST_BACKTRACE")
  })

  it("keep the learner's own line numbers, and add no warning of their own", async () => {
    const unit = plan("fn main() {\n    let unused = 1;\n}\n", [check("a", "fn run() {}\n")]).units[0]
    const reply = await Effect.runPromise(sandbox.compile(unit))
    if (reply._tag !== "Compiled") throw new Error(reply._tag)
    const own = reply.warnings.filter((warning) => warning.file !== "main.rs")
    expect(own).toEqual([])
    expect(reply.warnings).toContainEqual(expect.objectContaining({ file: "main.rs", line: 2 }))
  })

  it("name the check's file when the learner changed a signature", async () => {
    const unit = plan("fn half() {}\nfn main() {}\n", [check("calls", `${header}fn run() {\n    half(8);\n}\n`)])
      .units[0]
    const reply = await Effect.runPromise(sandbox.compile(unit))
    expect(reply).toMatchObject({
      _tag: "CompileFailed",
      diagnostics: [{ code: "E0061", file: "checks/calls.rs", line: 4 }],
    })
  })
})

describe("the profile", () => {
  it("is a debug build with a 64 MiB cap, on stable, that aborts on panic", async () => {
    const overflow = await run('fn main() { let x: u8 = std::hint::black_box(255); println!("{}", x + 1); }')
    expect(overflow.stderr).toContain("panicked at main.rs:1:")
    expect(overflow.stderr).toContain("attempt to add with overflow")
    const caught = await run(`fn main() { let _ = std::panic::catch_unwind(|| panic!("x")); println!("caught"); }`)
    expect(caught).toMatchObject({ _tag: "Trapped", stdout: "" })
    expect((await run('fn main() { println!("{}", usize::BITS) }')).stdout).toBe("32\n")
    expect((await run('fn main() { let v = vec![1u8; 100 << 20]; println!("{}", v[9]) }')).stderr).toContain(
      "memory allocation of 104857600 bytes failed",
    )
  })

  it("keeps deny-by-default lints as errors", async () => {
    expect(await compileSource(sandbox, "fn main() { let _x: u8 = 256; }")).toMatchObject({
      _tag: "CompileFailed",
      diagnostics: [{ code: "overflowing_literals", file: "main.rs", line: 1 }],
    })
  })

  it("lists and runs the learner's own tests", async () => {
    const wasm = await compileProgram(
      sandbox,
      "fn main() {}\n#[cfg(test)]\nmod tests {\n #[test] fn good() {}\n #[test] fn bad() { assert!(false) }\n}\n",
      "tests",
    )
    const { tests } = rust.harness
    const names = tests.parseList((await exec(wasm, tests.listArgv)).stdout)
    expect(names).toEqual(["tests::bad", "tests::good"])
    expect(await exec(wasm, tests.argvFor("tests::good"))).toMatchObject({ _tag: "Exited", code: 0 })
    expect(await exec(wasm, tests.argvFor("tests::bad"))).toMatchObject({ _tag: "Trapped" })
  })

  it("still builds the runner's committed fixture, byte for byte", async () => {
    // Differs? Run `pnpm fixtures` and commit the result.
    expect(Buffer.compare(await buildProbes(sandbox), await committedProbes())).toBe(0)
  })
})

describe("the service", () => {
  it("takes many jobs at once and answers each with its own program", async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => run(`fn main() { println!("job {i}", i = ${i}); }`)),
    )
    expect(answers.map((outcome) => outcome.stdout)).toEqual(answers.map((_, i) => `job ${i}\n`))
  })

  it("logs jobs without their source or the token", async () => {
    await compileSource(sandbox, 'fn main() { println!("very-private-source"); }')
    const logs = await sandbox.compose("logs")
    expect(logs).toContain('"outcome":"Compiled"')
    for (const secret of ["very-private-source", sandbox.token]) expect(logs).not.toContain(secret)
  })
})

describe.runIf(jail === "dev")("starting as production", () => {
  const start = (service: string, ...env: ReadonlyArray<string>) =>
    sandbox.compose("run", "--rm", "--no-deps", ...env.flatMap((pair) => ["--env", pair]), service).then(
      () => "started",
      (error) => `${error.stdout}${error.stderr}`,
    )

  it("is refused by the service and by the jail", async () => {
    expect(await start("compiler", "APP_ENV=production")).toContain("refused with APP_ENV=production")
    expect(await start("compiler", "JAIL=nsjail")).toContain("the nsjail jail did not answer")
    expect(await start("jail", "APP_ENV=production")).toContain("refused with APP_ENV=production")
    expect(await start("jail", "COMPILER_TOKEN=x")).toContain("where compiled code can read it")
  })
})
