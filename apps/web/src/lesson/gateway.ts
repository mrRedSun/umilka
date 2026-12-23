/** How the browser runtime reaches the server: server functions, and one download route. */
import { ExecutionRefused } from "@workspace/domain"
import type { ServerGateway } from "@workspace/runner"
import { Effect } from "effect"
import { callFailedWords, inputRefusedWords } from "../lib/call-failed.ts"
import { type CallFailed, call, type InputRefused } from "../server/call.ts"
import { CompileRun, PrepareCheck } from "../server/contracts.ts"
import { compileRun, prepareCheck } from "../server/functions.ts"

const unreachable = (detail: string) =>
  new ExecutionRefused({ reason: "sandbox-unavailable", detail, retryAfterMs: null })

/** Every way a call can fail, as the one error a runtime knows. */
const refusal = (
  error: ExecutionRefused | CallFailed | InputRefused | { readonly _tag: "Forbidden" | "Unauthenticated" | "NotFound" },
): ExecutionRefused => {
  switch (error._tag) {
    case "ExecutionRefused":
      return error
    case "CallFailed":
      return unreachable(callFailedWords(error))
    case "InputRefused":
      return new ExecutionRefused({ reason: "source-policy", detail: inputRefusedWords, retryAfterMs: null })
    case "NotFound":
      return unreachable("This step has changed. Reload the page.")
    case "Forbidden":
    case "Unauthenticated":
      return unreachable("You are signed out. Sign in, then try again.")
  }
}

/** A compile may wait for others, each with its own limit on the server. The learner can stop it before. */
const limitMs = 180_000

export const gateway: ServerGateway = {
  compileRun: (request) =>
    Effect.gen(function* () {
      const result = yield* Effect.promise((signal) => call(compileRun, CompileRun, request, { signal, limitMs }))
      return result.ok ? result.value : yield* refusal(result.error)
    }),
  prepareCheck: (request) =>
    Effect.gen(function* () {
      const result = yield* Effect.promise((signal) => call(prepareCheck, PrepareCheck, request, { signal, limitMs }))
      return result.ok ? result.value : yield* refusal(result.error)
    }),
  loadArtifact: (id) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(`/api/artifacts/${id}`, { signal })
        if (!response.ok) throw new Error(String(response.status))
        return response.arrayBuffer()
      },
      catch: () => unreachable("The compiled program could not be loaded. Try again."),
    }),
}
