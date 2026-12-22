/** Turns what happened in the jail into a reply. Pure. */
import { type CompileLimit, type CompileReply, SandboxFault } from "@workspace/compiler-protocol"
import { Result } from "effect"
import { parseDiagnostics } from "./diagnostics.ts"
import type { JailExit } from "./jail.ts"

type Exited = Extract<JailExit, { readonly _tag: "Exited" }>

/**
 * rustc exits 1 for two very different reasons. A mistake in the source is the learner's answer. A
 * limit or a broken disk is not, although it also arrives as an error: the linker is a child of
 * rustc, so a signal that hit the linker shows up only in rustc's message about it. Those messages
 * point at no source, and a learner cannot fake that: compile_error! has a place.
 */
const limitBehind = (unplaced: ReadonlyArray<string>, refused: Exited["refused"]): CompileLimit | null => {
  for (const message of unplaced) {
    const signal = /^linking with .* failed: signal: (\d+)/.exec(message)?.[1]
    if (signal === "25" || message.includes("(os error 27)")) return "output"
    if (signal === "24") return "cpu"
    if (signal === "9" && refused.includes("memory")) return "memory"
    // The job tmpfs is full, and tmpfs pages are memory.
    if (message.includes("(os error 28)") || message.includes("No space left on device")) return "memory"
    if (message.includes("(os error 11)") && refused.includes("pids")) return "pids"
  }
  return null
}

const sandboxAtFault = (message: string): boolean =>
  /\(os error \d+\)|^linking with .* failed: signal: |^could not exec the linker/.test(message)

export const interpret = (exit: JailExit): Result.Result<CompileReply, SandboxFault> => {
  if (exit._tag === "Killed") return Result.succeed({ _tag: "LimitExceeded", limit: exit.limit })
  const { diagnostics, unplaced } = parseDiagnostics(exit.diagnostics)

  if (exit.code === 0) {
    return exit.wasm === null
      ? Result.fail(new SandboxFault({ detail: "the compiler succeeded but wrote no program" }))
      : Result.succeed({ _tag: "Compiled", wasm: exit.wasm, warnings: diagnostics })
  }
  const limit = limitBehind(unplaced, exit.refused)
  if (limit !== null) return Result.succeed({ _tag: "LimitExceeded", limit })
  if (exit.code === 1 && diagnostics.some((d) => d.severity === "error") && !unplaced.some(sandboxAtFault)) {
    return Result.succeed({ _tag: "CompileFailed", diagnostics })
  }
  // rustc panics (exit 101) when it cannot start a thread.
  if (exit.refused.includes("pids")) return Result.succeed({ _tag: "LimitExceeded", limit: "pids" })
  return Result.fail(new SandboxFault({ detail: `the compiler failed with exit code ${exit.code}` }))
}
