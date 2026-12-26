/**
 * The compile workers as one pool of slots: which of them are there, and which one gets the next job. Each
 * worker has a fiber that asks it how it is. A worker is up from a good answer until something goes wrong
 * with it, and only one that is up gets jobs.
 *
 * What is free is never kept, only worked out: a worker's slots less the jobs it has. So a worker that
 * goes, comes back or changes its number of slots while it has jobs cannot make a slot appear twice.
 */
import {
  CompilerBusy,
  type CompilerOutput,
  CompilerTooSlow,
  CompilerUnavailable,
  type CompileSlot,
  type CompileWorkers,
  type WorkerLost,
} from "@workspace/app"
import type { SandboxBusy } from "@workspace/compiler-protocol"
import type { BuildUnit } from "@workspace/domain"
import { Clock, Data, Deferred, Effect, Exit, Latch, Option, Result, Schedule, type Scope } from "effect"

/** The worker answered, and this app must not use it. */
export class CompilerRefused extends Data.TaggedError("CompilerRefused")<{ readonly message: string }> {}

/** One worker, as the pool needs it. */
export interface CompileWorker {
  /** How many jobs it takes at once, when it is there and may be used. */
  readonly ask: Effect.Effect<{ readonly slots: number }, CompilerUnavailable | CompilerRefused>
  readonly compile: (unit: BuildUnit) => Effect.Effect<CompilerOutput, SandboxBusy | WorkerLost | CompilerUnavailable>
}

/** The worker tests its jail before it answers, for ten seconds at most (apps/compiler, self-test.ts). */
const askMs = 12_000
/** The app starts without a worker that takes longer: reading lessons needs none. */
const bootMs = 5_000
/**
 * How often a worker without work is asked. That is how a change of its slots or its jail is noticed, and
 * that it is gone, before a learner notices. Each time costs it as much as a small compile.
 */
const idleMs = 60_000
/**
 * The pauses for one that does not answer, each twice as long as the one before. When it is back, that is
 * noticed after 30 s at the latest, and one that is off costs next to nothing.
 */
const pauseMs = { first: 1_000, longest: 30_000 }
/**
 * How long a job waits for any worker to come back. A worker that gets a new certificate or a new image is
 * back in a few seconds, and nobody has to notice.
 */
const patienceMs = 10_000
/**
 * A worker has no queue, and needs a moment to end the processes of a job that somebody stopped. The app
 * knows of the free slot before the worker does, so its next job may come too early.
 */
const tooEarly = { pauseMs: 50, forMs: 2_000 }

interface Member {
  /** From 1, as an operator counts the addresses in the settings. */
  readonly position: number
  readonly worker: CompileWorker
  slots: number
  running: number
  up: boolean
  /** How often it was asked, and how often a job gave reason to ask again. */
  asked: number
  doubts: number
  refusal: CompilerRefused | null
  /** What the log said last, so that it says only what has changed. */
  said: string
  /** Ends the pause before the next question. */
  readonly askNow: Latch.Latch
}

export const makeCompilePool = (
  workers: ReadonlyArray<CompileWorker>,
  { timeoutMs }: { readonly timeoutMs: number },
): Effect.Effect<CompileWorkers["Service"], CompilerRefused, Scope.Scope> =>
  Effect.gen(function* () {
    const members = workers.map(
      (worker, index): Member => ({
        ...{ position: index + 1, worker, slots: 0, running: 0, up: false, asked: 0, doubts: 0 },
        ...{ refusal: null, said: "", askNow: Latch.makeUnsafe() },
      }),
    )
    const isFree = ({ up, running, slots }: Member) => up && running < slots
    const workersUp = () => members.filter(({ up }) => up).length

    /** Since when no worker has been up. */
    let awaySince = yield* Clock.currentTimeMillis
    let changed = Deferred.makeUnsafe<void>()
    const announce = Effect.sync(() => {
      const before = changed
      changed = Deferred.makeUnsafe()
      Deferred.doneUnsafe(before, Exit.void)
    })
    /** Looks again after every change. It looks and begins to wait in one step, so no change is missed. */
    const until = (holds: () => boolean): Effect.Effect<void> =>
      Effect.suspend(() => (holds() ? Effect.void : Effect.andThen(Deferred.await(changed), until(holds))))

    const takeDown = (member: Member) =>
      Effect.gen(function* () {
        const last = member.up && workersUp() === 1
        member.up = false
        if (last) awaySince = yield* Clock.currentTimeMillis
        yield* announce
      })
    /** Something went wrong with a job. The worker gets no other one until it has answered a new question. */
    const doubt = (member: Member) =>
      Effect.gen(function* () {
        member.doubts += 1
        yield* takeDown(member)
        // Last, because the watching fiber may go on at once, and it asks only a worker that is down or idle.
        member.askNow.openUnsafe()
      })

    const say = (member: Member, line: string, more: Readonly<Record<string, unknown>>, isGood: boolean) => {
      const words = JSON.stringify([line, more])
      if (words === member.said) return Effect.void
      member.said = words
      return (isGood ? Effect.logInfo(line) : Effect.logWarning(line)).pipe(
        Effect.annotateLogs({ worker: member.position, ...more, workersUp: workersUp() }),
      )
    }

    const askOnce = Effect.fnUntraced(function* (member: Member) {
      const { doubts } = member
      const answer = yield* member.worker.ask.pipe(
        Effect.timeoutOrElse({
          duration: askMs,
          orElse: () => Effect.fail(new CompilerUnavailable({ detail: "no answer in time" })),
        }),
        Effect.result,
      )
      member.asked += 1
      if (Result.isFailure(answer)) {
        const { failure } = answer
        const isRefusal = failure._tag === "CompilerRefused"
        member.refusal = isRefusal ? failure : null
        yield* takeDown(member)
        return yield* isRefusal
          ? say(member, "a compile worker must not be used", { detail: failure.message }, false)
          : say(member, "a compile worker does not answer", { detail: failure.detail }, false)
      }
      member.refusal = null
      member.slots = answer.success.slots
      // It may have answered before the job was lost that raised the doubt. Then only the next answer counts.
      member.up = member.doubts === doubts
      yield* announce
      if (member.up) yield* say(member, "a compile worker is up", { slots: member.slots }, true)
    })

    const watch = Effect.fnUntraced(function* (member: Member) {
      let failures = 0
      while (true) {
        // Whoever opens it from here on is heard after this question.
        member.askNow.closeUnsafe()
        // While it works its jobs tell whether it is there, and it may have no core to spare for a question.
        if (!member.up || member.running === 0) yield* askOnce(member)
        failures = member.up ? 0 : failures + 1
        const pause = member.up ? idleMs : Math.min(pauseMs.first * 2 ** (failures - 1), pauseMs.longest)
        const woken = yield* Effect.timeoutOption(member.askNow.await, pause)
        // Somebody waits for it, or it was up a moment ago: begin with the short pauses again.
        if (Option.isSome(woken)) failures = 0
      }
    })
    yield* Effect.forEach(members, (member) => Effect.forkScoped(watch(member)), { discard: true })

    yield* until(() => workersUp() > 0 || members.every(({ asked }) => asked > 0)).pipe(Effect.timeoutOption(bootMs))
    // One that does not answer may come back as a good one. When all of them must not be used, the settings are wrong.
    const refusals = members.flatMap(({ refusal, position }) => (refusal === null ? [] : [{ refusal, position }]))
    if (refusals.length === members.length) {
      const [only, ...more] = refusals
      if (only !== undefined && more.length === 0) return yield* only.refusal
      const message = refusals.map(({ refusal, position }) => `compile worker ${position}: ${refusal.message}`)
      return yield* new CompilerRefused({ message: message.join("; ") })
    }

    /**
     * Asks every worker at once, again every second while a job waits, and is done when one is up. After a
     * long absence it gives up as soon as all have been asked, so that a learner does not wait for a worker
     * that has been off all night.
     */
    const comesBack = Effect.gen(function* () {
      const longGone = (yield* Clock.currentTimeMillis) - awaySince >= patienceMs
      const before = members.map(({ asked }) => asked)
      const askAll = Effect.sync(() => {
        for (const { askNow } of members) askNow.openUnsafe()
      })
      const isHopeless = () => longGone && members.every(({ asked }, index) => asked > (before[index] ?? 0))
      yield* until(() => workersUp() > 0 || isHopeless()).pipe(
        Effect.raceFirst(Effect.forever(Effect.andThen(askAll, Effect.sleep(pauseMs.first)))),
        Effect.timeoutOption(patienceMs),
      )
      if (workersUp() === 0) return yield* new CompilerUnavailable({ detail: "no compile worker is up" })
    })

    const free: Effect.Effect<void, CompilerUnavailable> = Effect.suspend(() => {
      if (members.some(isFree)) return Effect.void
      return Effect.andThen(workersUp() > 0 ? Deferred.await(changed) : comesBack, free)
    })

    const compileOn = (member: Member, unit: BuildUnit) =>
      member.worker.compile(unit).pipe(
        // From the moment the worker has it. A job that came too early was never taken, and starts again.
        Effect.timeoutOrElse({ duration: timeoutMs, orElse: () => Effect.fail(new CompilerTooSlow()) }),
        Effect.retry({
          while: ({ _tag }) => _tag === "SandboxBusy",
          schedule: Schedule.spaced(tooEarly.pauseMs).pipe(Schedule.upTo({ duration: tooEarly.forMs })),
        }),
        Effect.mapError((error) => (error._tag === "SandboxBusy" ? new CompilerBusy() : error)),
        Effect.tapError(() => doubt(member)),
      )

    return {
      free,
      take: Effect.sync((): Option.Option<CompileSlot> => {
        const [first, ...others] = members.filter(isFree)
        if (first === undefined) return Option.none()
        // The one with the fewest jobs, and of those the first in the settings.
        const member = others.reduce((best, other) => (other.running < best.running ? other : best), first)
        member.running += 1
        let isHeld = true
        return Option.some({
          worker: member.position,
          workersUp: workersUp(),
          compile: (unit) => compileOn(member, unit),
          release: Effect.suspend(() => {
            if (!isHeld) return Effect.void
            isHeld = false
            member.running -= 1
            return announce
          }),
        })
      }),
    }
  })
