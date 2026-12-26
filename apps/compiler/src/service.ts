/**
 * The HTTP side: checks the token, the job and the queue, and asks the jail. Never runs a compiler itself.
 */
import { createHash, timingSafeEqual } from "node:crypto"
import {
  type CompileJob,
  type CompileReply,
  CompilerApi,
  InvalidJob,
  SandboxAuth,
  SandboxDenied,
} from "@workspace/compiler-protocol"
import { sourceBytes } from "@workspace/domain"
import { Effect, Exit, Layer, Redacted } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { makeAdmission } from "./admission.ts"
import { interpret } from "./interpret.ts"
import { Jail } from "./jail.ts"
import { profiles } from "./profiles.ts"

/** Compares digests, so neither the length nor the first wrong byte shows in the time it takes. */
export const tokenMatches = (given: string, expected: Redacted.Redacted<string>): boolean => {
  const digest = (text: string) => createHash("sha256").update(text).digest()
  return timingSafeEqual(digest(given), digest(Redacted.value(expected)))
}

/** Without a token everybody gets in who reaches the service, which only a Unix socket allows (config.ts). */
export const AuthLive = (token: Redacted.Redacted<string> | undefined): Layer.Layer<SandboxAuth> =>
  Layer.succeed(
    SandboxAuth,
    SandboxAuth.of({
      bearer: (handler, { credential }) =>
        token === undefined || tokenMatches(Redacted.value(credential), token)
          ? handler
          : Effect.fail(new SandboxDenied()),
    }),
  )

/** What the schema cannot see. Paths, file count and size are already checked by CompileJob. */
export const jobProblem = (job: CompileJob): string | null => {
  const profile = profiles.get(job.profile)
  if (profile === undefined) return "unknown profile"
  if (job.files[job.entry] === undefined) return "the entry file is missing"
  const stray = Object.keys(job.files).find((path) => !path.endsWith(profile.extension))
  return stray === undefined ? null : `every file must end in ${profile.extension}`
}

/** One line per job. The type is the list of what may be logged: no source, no token, no paths. */
interface JobLog {
  readonly profile: string
  readonly output: CompileJob["output"]
  readonly files: number
  readonly bytes: number
  readonly outcome: CompileReply["_tag"] | "Refused" | "Interrupted"
  readonly reason?: string
  readonly ms: number
  /** The most the job used. docs/COMPILE-MACHINE.md compares it with the limit. */
  readonly memoryMiB?: number
}

const outcomeOf = (exit: Exit.Exit<CompileReply, { readonly _tag: string; readonly detail?: string }>) => {
  if (Exit.isSuccess(exit)) {
    const reply = exit.value
    return { outcome: reply._tag, ...(reply._tag === "LimitExceeded" ? { reason: reply.limit } : {}) }
  }
  const failure = Exit.findErrorOption(exit)
  if (failure._tag === "None") return { outcome: "Interrupted" as const }
  const { _tag, detail } = failure.value
  return { outcome: "Refused" as const, reason: detail === undefined ? _tag : `${_tag}: ${detail}` }
}

export const JobsLive = (options: { readonly slots: number; readonly queue: number }) =>
  HttpApiBuilder.group(CompilerApi, "jobs", (handlers) =>
    Effect.gen(function* () {
      const jail = yield* Jail
      const admit = yield* makeAdmission(options)

      const compile = Effect.fnUntraced(function* (job: CompileJob, used: (bytes: number) => void) {
        const problem = jobProblem(job)
        if (problem !== null) return yield* new InvalidJob({ detail: problem })
        const exit = yield* admit(jail.run(job))
        if (exit.memoryPeak !== undefined) used(exit.memoryPeak)
        return yield* Effect.fromResult(interpret(exit))
      })

      return handlers
        .handle("compile", ({ payload: job }) =>
          Effect.suspend(() => {
            const started = performance.now()
            let memory: Pick<JobLog, "memoryMiB"> = {}
            const run = compile(job, (bytes) => {
              memory = { memoryMiB: Math.ceil(bytes / 1024 / 1024) }
            })
            return Effect.onExit(run, (exit) =>
              Effect.annotateLogs(Effect.logInfo("compile"), {
                profile: job.profile,
                output: job.output,
                files: Object.keys(job.files).length,
                bytes: sourceBytes(job.files),
                ...outcomeOf(exit),
                ms: Math.round(performance.now() - started),
                ...memory,
              } satisfies JobLog),
            )
          }),
        )
        .handle("health", () =>
          Effect.as(jail.ready, { profiles: [...profiles.keys()], jail: jail.kind, slots: options.slots }),
        )
    }),
  )
