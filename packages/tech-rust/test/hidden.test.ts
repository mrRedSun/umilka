/**
 * What a hidden check gives away when it does not compile: nothing. The compiler texts are rustc
 * 1.100.1's; tests/sandbox/hidden.test.ts asks the real compiler.
 */
import { CheckId, type Diagnostic, FilePath, SourceFiles } from "@workspace/domain"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { rust } from "../src/index.ts"

const starter = Schema.decodeUnknownSync(SourceFiles)({
  "main.rs": "fn fib(n: u32) -> u32 { todo!() }\nfn main() {}\n",
})
const hidden = [CheckId.make("larger_values")]
const redact = (...diagnostics: ReadonlyArray<Diagnostic>) =>
  rust.harness.withoutHiddenChecks(diagnostics, { hidden, starter })

const file = FilePath.make("checks/larger_values.rs")
const mismatch: Diagnostic = {
  severity: "error",
  code: "E0308",
  message: "mismatched types: expected `u8`, found `832040`",
  file,
  line: 7,
  column: 20,
  rendered: `error[E0308]: mismatched types
 --> checks/larger_values.rs:7:20
  |
7 |     assert_eq!(fib(30), 832040, "fib(30)");
  |                --- ^^ expected \`u8\`, found \`i32\`
  |
note: function defined here
 --> main.rs:12:4
`,
}
const own: Diagnostic = {
  severity: "error",
  code: "E0425",
  message: "cannot find value `x` in this scope",
  file: FilePath.make("main.rs"),
  line: 2,
  rendered: "error[E0425]: cannot find value `x` in this scope\n --> main.rs:2:5\n",
}

describe("withoutHiddenChecks", () => {
  it("says what sort of mistake it is, and points at the learner's function", () => {
    expect(redact(mismatch)).toEqual([
      {
        severity: "error",
        message:
          "A hidden check cannot use your code: a function's parameters or return type are not what the task asks for.",
        rendered: "",
        file: "main.rs",
        line: 12,
        column: 4,
      },
    ])
  })

  it("names a missing function only when the learner was given it", () => {
    const missing = (name: string): Diagnostic => ({
      severity: "error",
      code: "E0425",
      message: `cannot find function \`${name}\` in this scope`,
      file,
      line: 6,
      rendered: `error[E0425]\n --> checks/larger_values.rs:6:16\n | assert_eq!(${name}(25), 75025)`,
    })
    expect(redact(missing("fib"))[0]?.message).toBe(
      "A hidden check uses `fib`, which your code no longer has. Keep the names from the starter code.",
    )
    const secret = JSON.stringify(redact(missing("secret_helper")))
    expect(secret).toContain("a name it needs is missing")
    expect(secret).not.toMatch(/secret_helper|75025|larger_values/)
  })

  it("has words for an error it does not know", () => {
    const { code: _code, ...unknown } = mismatch
    expect(redact(unknown)[0]?.message).toContain("does not compile together with your code")
  })

  it("drops a diagnostic in the learner's file that quotes the check in passing", () => {
    const quoted = {
      ...own,
      message: "fib(30) 832040",
      rendered: " --> main.rs:1:1\n ::: checks/larger_values.rs:7:5\n | fib(30), 832040",
    }
    expect(JSON.stringify(redact(quoted))).not.toContain("832040")
  })

  it("shows the learner's own errors alone, and keeps visible checks as they are", () => {
    const visible = { ...mismatch, file: FilePath.make("checks/small_values.rs"), rendered: "checks/small_values.rs" }
    expect(redact(mismatch, own)).toEqual([own])
    expect(redact(visible)).toEqual([visible])
  })

  it("says it once for many errors, and drops hidden warnings", () => {
    expect(redact(mismatch, { ...mismatch, line: 6 })).toHaveLength(1)
    expect(redact({ ...mismatch, severity: "warning" })).toEqual([])
  })

  it("changes nothing when no check is hidden", () => {
    expect(rust.harness.withoutHiddenChecks([mismatch], { hidden: [], starter })).toEqual([mismatch])
  })
})
