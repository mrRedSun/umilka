import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { diagnosticCaps, parseDiagnostics } from "../src/diagnostics.ts"
import { interpret } from "../src/interpret.ts"
import type { JailExit } from "../src/jail.ts"
import { limitOf } from "../src/run-job.ts"
import { placed, unplaced } from "./rustc.ts"

const none = { memory: 0, pids: 0 }

describe("limitOf", () => {
  it.each([
    ["our kill at the wall clock", { signal: "SIGKILL", killedFor: "wall" }, none, "wall"],
    ["our kill at the diagnostics cap", { signal: "SIGKILL", killedFor: "output" }, none, "output"],
    ["our kill, although memory ran out too", { signal: "SIGKILL", killedFor: "wall" }, { memory: 1, pids: 0 }, "wall"],
    ["a file past RLIMIT_FSIZE", { signal: "SIGXFSZ", killedFor: null }, none, "output"],
    ["RLIMIT_CPU", { signal: "SIGXCPU", killedFor: null }, none, "cpu"],
    ["the OOM killer", { signal: "SIGKILL", killedFor: null }, { memory: 1, pids: 0 }, "memory"],
    ["LLVM without a thread", { signal: "SIGABRT", killedFor: null }, { memory: 0, pids: 2 }, "pids"],
    ["a normal exit", { signal: null, killedFor: null }, { memory: 1, pids: 1 }, null],
    ["a SIGKILL nobody explains", { signal: "SIGKILL", killedFor: null }, none, undefined],
    ["a crash", { signal: "SIGSEGV", killedFor: null }, { memory: 1, pids: 1 }, undefined],
    ["an abort with threads to spare", { signal: "SIGABRT", killedFor: null }, none, undefined],
  ] as const)("%s", (_name, end, refused, limit) => {
    expect(limitOf(end, refused)).toBe(limit)
  })
})

const exited = (over: Partial<Extract<JailExit, { _tag: "Exited" }>>): JailExit => ({
  _tag: "Exited",
  code: 1,
  diagnostics: "",
  wasm: null,
  refused: [],
  ...over,
})
const reply = (exit: JailExit) => Result.getOrElse(interpret(exit), (fault) => fault)

describe("interpret", () => {
  const wasm = new Uint8Array([0, 97, 115, 109])

  it("passes the program on with its warnings", () => {
    const warning = placed("warning", "unused variable: `x`")
    expect(
      reply(exited({ code: 0, wasm, diagnostics: `${warning}\n${unplaced("warning", "1 warning emitted")}\n` })),
    ).toEqual({
      _tag: "Compiled",
      wasm,
      warnings: [expect.objectContaining({ severity: "warning", message: "unused variable: `x`" })],
    })
  })

  it("calls it a compile failure only when rustc exits 1 with an error", () => {
    const error = placed("error", "mismatched types", "E0308")
    expect(reply(exited({ diagnostics: error }))).toMatchObject({
      _tag: "CompileFailed",
      diagnostics: [{ code: "E0308" }],
    })
    expect(reply(exited({ diagnostics: error, code: 101 }))).toMatchObject({ _tag: "SandboxFault" })
    expect(reply(exited({ diagnostics: placed("warning", "unused") }))).toMatchObject({ _tag: "SandboxFault" })
    expect(reply(exited({}))).toMatchObject({ _tag: "SandboxFault" })
    expect(reply(exited({ code: 0 }))).toMatchObject({ _tag: "SandboxFault" })
  })

  it("blames the source for a library it asked for and the linker cannot find", () => {
    const missing = unplaced("error", "could not find native static library `evil`, perhaps an -L flag is missing?")
    expect(reply(exited({ diagnostics: missing }))).toMatchObject({ _tag: "CompileFailed" })
    const undefinedSymbol = unplaced("error", "linking with `rust-lld` failed: exit status: 1")
    expect(reply(exited({ diagnostics: undefinedSymbol }))).toMatchObject({ _tag: "CompileFailed" })
  })

  it.each([
    ["linking with `rust-lld` failed: signal: 25 (SIGXFSZ)", [], "output"],
    ["linking with `rust-lld` failed: signal: 24 (SIGXCPU)", [], "cpu"],
    ["linking with `rust-lld` failed: signal: 9 (SIGKILL)", ["memory"], "memory"],
    ["failed to write main.o: No space left on device (os error 28)", [], "memory"],
    ["failed to write main.o: File too large (os error 27)", [], "output"],
    ["could not exec the linker: Resource temporarily unavailable (os error 11)", ["pids"], "pids"],
  ] as const)("sees the limit behind: %s", (message, refused, limit) => {
    expect(reply(exited({ diagnostics: unplaced("error", message), refused: [...refused] }))).toEqual({
      _tag: "LimitExceeded",
      limit,
    })
  })

  it("blames the sandbox for a killed linker or a broken disk", () => {
    for (const message of [
      "linking with `rust-lld` failed: signal: 9 (SIGKILL)",
      "linking with `rust-lld` failed: signal: 11 (SIGSEGV)",
      "couldn't create a temp dir: Permission denied (os error 13)",
      "could not exec the linker: Resource temporarily unavailable (os error 11)",
    ]) {
      expect(reply(exited({ diagnostics: unplaced("error", message) })), message).toMatchObject({
        _tag: "SandboxFault",
      })
    }
  })

  it("cannot be talked into a limit or a fault by the source", () => {
    const forged = placed("error", "No space left on device (os error 28)")
    expect(reply(exited({ diagnostics: forged }))).toMatchObject({ _tag: "CompileFailed" })
    // `include_str!("missing.txt")` is the learner's mistake.
    const missing = placed("error", "couldn't read `missing.txt`: No such file or directory (os error 2)")
    expect(reply(exited({ diagnostics: missing }))).toMatchObject({ _tag: "CompileFailed" })
  })

  it("reports a rustc panic without a thread to start as the pids limit", () => {
    expect(reply(exited({ code: 101, refused: ["pids"] }))).toEqual({ _tag: "LimitExceeded", limit: "pids" })
  })
})

describe("parseDiagnostics", () => {
  it("keeps place, code and rendering, and drops the summaries", () => {
    const stderr = [
      placed("error", "mismatched types", "E0308"),
      unplaced("error", "aborting due to 1 previous error; 1 warning emitted"),
      unplaced("failure-note", "For more information about this error, try `rustc --explain E0308`."),
      "not json",
      "",
    ].join("\n")
    expect(parseDiagnostics(stderr)).toEqual({
      diagnostics: [
        {
          severity: "error",
          message: "mismatched types",
          code: "E0308",
          file: "main.rs",
          line: 2,
          column: 5,
          rendered: "error: mismatched types",
        },
      ],
      unplaced: [],
    })
  })

  it("names no file outside the job", () => {
    const inStd = placed("error", "x", undefined, "/rustc/20ddd0171/library/std/src/macros.rs")
    expect(parseDiagnostics(inStd).diagnostics[0]).not.toHaveProperty("file")
  })

  it("caps the count, errors first and in order, and cuts long texts", () => {
    const warnings = Array.from({ length: diagnosticCaps.count }, (_, i) => placed("warning", `w${i}`))
    const { diagnostics } = parseDiagnostics([...warnings, placed("error", "late")].join("\n"))
    expect(diagnostics).toHaveLength(diagnosticCaps.count)
    expect(diagnostics.at(-1)).toMatchObject({ severity: "error", message: "late" })
    expect(diagnostics[0]).toMatchObject({ message: "w0" })

    const [long] = parseDiagnostics(placed("error", "x".repeat(100_000))).diagnostics
    expect(long?.message.length).toBeLessThan(diagnosticCaps.messageChars + 20)
    expect(long?.rendered.length).toBeLessThan(diagnosticCaps.renderedChars + 20)
  })
})
