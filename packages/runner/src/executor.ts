/**
 * The parent side of a WasiExecutor, the same for browser workers and Node threads: one program
 * per worker at a time, the wall clock kept from outside, and stopped workers replaced.
 */
import type { ExecOutcome } from "@workspace/domain"
import { Effect, Semaphore } from "effect"
import type { WorkerReply, WorkerRequest } from "./core.ts"
import { type ExecEvent, ExecutorBroken, type WasiExecutor } from "./index.ts"

/** The parts of Worker that both platforms have. */
export interface WorkerHandle {
  readonly post: (request: WorkerRequest) => void
  readonly listen: (onReply: (reply: WorkerReply) => void, onError: (message: string) => void) => void
  readonly terminate: () => void
}

export interface ExecutorOptions {
  readonly spawn: () => WorkerHandle
  /** Programs running at once, each in its own worker. */
  readonly concurrency: number
  /** A bound on workers that still burn CPU after they were stopped. Null: they stop at once. */
  readonly lingering: { readonly max: number; readonly windowMs: number } | null
  /** For a worker that never answers, so a broken page does not wait for ever. */
  readonly startMs?: number
}

/** Loading the worker's script can take a slow network. The program's own limit has not started. */
const defaultStartMs = 15_000

export interface Executor {
  readonly executor: WasiExecutor
  /** Terminates every worker. */
  readonly close: Effect.Effect<void>
}

export const makeExecutor = (options: ExecutorOptions): Effect.Effect<Executor> =>
  Effect.gen(function* () {
    const slots = yield* Semaphore.make(options.concurrency)
    const idle: Array<WorkerHandle> = []
    const busy = new Set<WorkerHandle>()
    /** When each recently stopped worker was stopped, oldest first. */
    let stoppedAt: ReadonlyArray<number> = []
    let seq = 0

    /** Waits until fewer than `max` stopped workers can still be winding down. */
    const coolDown = (onEvent: ((event: ExecEvent) => void) | undefined): Effect.Effect<void> =>
      Effect.suspend(() => {
        if (options.lingering === null) return Effect.void
        const { max, windowMs } = options.lingering
        const now = performance.now()
        stoppedAt = stoppedAt.filter((at) => now - at < windowMs)
        const blocking = stoppedAt[stoppedAt.length - max]
        if (blocking === undefined) return Effect.void
        const ms = Math.ceil(blocking + windowMs - now)
        onEvent?.({ _tag: "CoolingDown", ms })
        return Effect.sleep(ms)
      })

    const run: WasiExecutor["exec"] = (artifact, { argv, stdin, limits, onEvent }) =>
      Effect.callback<ExecOutcome, ExecutorBroken>((resume) => {
        const worker = idle.pop() ?? options.spawn()
        busy.add(worker)
        seq += 1
        const current = seq
        const output = { stdout: "", stderr: "" }
        let timer: ReturnType<typeof setTimeout>

        /** False when the program has already ended, so whoever ends it first wins. */
        const settle = (): boolean => {
          clearTimeout(timer)
          return busy.delete(worker)
        }
        /** The program may be looping, so its worker cannot be used again. */
        const stop = (): boolean => {
          if (!settle()) return false
          worker.terminate()
          stoppedAt = [...stoppedAt, performance.now()]
          return true
        }
        const finish = (outcome: ExecOutcome) => {
          if (!settle()) return
          idle.push(worker)
          resume(Effect.succeed(outcome))
        }
        const broken = (detail: string) => {
          if (stop()) resume(Effect.fail(new ExecutorBroken({ detail })))
        }

        worker.listen((reply) => {
          if (reply.seq !== current || !busy.has(worker)) return
          switch (reply._tag) {
            case "Started":
              clearTimeout(timer)
              timer = setTimeout(() => {
                if (stop()) resume(Effect.succeed({ _tag: "TimedOut", ...output, limitMs: limits.wallMs }))
              }, limits.wallMs)
              return
            case "Output":
              output[reply.stream] += reply.text
              onEvent?.({ _tag: "Output", stream: reply.stream, text: reply.text })
              return
            case "Unusable":
              return broken(reply.error)
            case "Finished": {
              const { end, ms } = reply
              switch (end._tag) {
                case "Exited":
                  return finish({ ...end, ...output, ms })
                case "Trapped":
                  return finish({ ...end, ...output, ms })
                case "OutputLimit":
                  return finish({ ...end, ...output, limitBytes: limits.outputBytes })
              }
            }
          }
        }, broken)
        timer = setTimeout(() => broken("the worker did not start"), options.startMs ?? defaultStartMs)
        worker.post({
          seq: current,
          id: artifact.id,
          bytes: artifact.bytes,
          argv,
          stdin,
          outputBytes: limits.outputBytes,
        })
        return Effect.sync(stop)
      })

    return {
      executor: {
        exec: (artifact, execOptions) =>
          Semaphore.withPermit(slots, Effect.andThen(coolDown(execOptions.onEvent), run(artifact, execOptions))),
      },
      close: Effect.sync(() => {
        for (const worker of [...idle.splice(0), ...busy]) worker.terminate()
        busy.clear()
      }),
    }
  })
