/** Run, Check and Stop as a component sees them: one thing at a time, and what to show about it. */
import type { ExecutionRefused } from "@workspace/domain"
import type { CheckReport, ExecutionRuntime, RunReport, RuntimeEvent } from "@workspace/runner"
import { Effect, Exit, Fiber, Result } from "effect"
import { useCallback, useEffect, useRef, useState } from "react"

export interface Working {
  readonly _tag: "Working"
  readonly task: "run" | "check"
  readonly phase: "compiling" | "waiting" | "running"
  /** Which program of how many: a check run starts one per check. */
  readonly index: number
  readonly of: number
  readonly stdout: string
  readonly stderr: string
}

export type Activity =
  | { readonly _tag: "Idle" }
  | Working
  | { readonly _tag: "Ran"; readonly report: RunReport }
  | { readonly _tag: "Checked"; readonly report: CheckReport }
  | { readonly _tag: "Refused"; readonly error: ExecutionRefused }
  /** Holds what the program had printed. */
  | { readonly _tag: "Stopped"; readonly stdout: string; readonly stderr: string }
  | { readonly _tag: "Broken" }

const starting = (task: Working["task"]): Working => ({
  ...{ _tag: "Working", task, phase: "compiling", index: 0, of: 1 },
  ...{ stdout: "", stderr: "" },
})

const advance = (activity: Working, event: RuntimeEvent): Working => {
  switch (event._tag) {
    case "Compiling":
      return activity
    case "CoolingDown":
      return { ...activity, phase: "waiting" }
    case "Executing":
      return { ...activity, phase: "running", index: event.index, of: event.of }
    case "Output":
      return { ...activity, phase: "running", [event.stream]: activity[event.stream] + event.text }
  }
}

/** A task ends in a report, a refusal, or with null when it was stopped or broke. */
type Task<A> = (runtime: ExecutionRuntime, onEvent: (event: RuntimeEvent) => void) => Effect.Effect<A, ExecutionRefused>

export interface Execution {
  readonly activity: Activity
  readonly working: boolean
  readonly run: (task: Task<RunReport>) => Promise<RunReport | null>
  readonly check: (task: Task<CheckReport>) => Promise<CheckReport | null>
  readonly stop: () => void
}

export const useExecution = (runtime: ExecutionRuntime | null): Execution => {
  const [activity, setActivity] = useState<Activity>({ _tag: "Idle" })
  const current = useRef<Fiber.Fiber<unknown, unknown> | null>(null)

  const start = useCallback(
    async <A>(kind: Working["task"], task: Task<A>, done: (report: A) => Activity): Promise<A | null> => {
      if (runtime === null || current.current !== null) return null
      setActivity(starting(kind))
      const onEvent = (event: RuntimeEvent) =>
        setActivity((before) => (before._tag === "Working" ? advance(before, event) : before))
      const fiber = Effect.runFork(Effect.result(task(runtime, onEvent)))
      current.current = fiber
      const exit = await Effect.runPromise(Fiber.await(fiber))
      current.current = null
      if (Exit.isFailure(exit)) {
        // Stopped by the learner, unless the task itself broke.
        setActivity((before) =>
          Exit.hasInterrupts(exit) && before._tag === "Working"
            ? { _tag: "Stopped", stdout: before.stdout, stderr: before.stderr }
            : { _tag: "Broken" },
        )
        return null
      }
      if (Result.isFailure(exit.value)) {
        setActivity({ _tag: "Refused", error: exit.value.failure })
        return null
      }
      setActivity(done(exit.value.success))
      return exit.value.success
    },
    [runtime],
  )

  const stop = useCallback(() => {
    if (current.current !== null) Effect.runFork(Fiber.interrupt(current.current))
  }, [])
  // Leaving the step stops its program.
  useEffect(() => stop, [stop])

  return {
    activity,
    working: activity._tag === "Working",
    run: useCallback((task) => start("run", task, (report) => ({ _tag: "Ran", report })), [start]),
    check: useCallback((task) => start("check", task, (report) => ({ _tag: "Checked", report })), [start]),
    stop,
  }
}
