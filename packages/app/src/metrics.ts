/**
 * What the server's owner can measure: one line in the JSON log for each event, next to the access log.
 * Rates and percentiles come from the lines (docs/OPERATIONS.md), so no port has to be kept private for
 * them. No line names a learner or holds their code.
 */
import type { EvidenceRejected, ExecutionRefused, Step } from "@workspace/domain"
import { Effect } from "effect"

/** What came of a program that was compiled. */
export type Compiled = "compiled" | "compile-failed" | "limit-exceeded"
type Purpose = "run" | "check"

type Measured =
  /** A program was asked for and there is an answer. `cached` tells hits from misses. */
  | { readonly event: "compile"; readonly purpose: Purpose; readonly cached: boolean; readonly outcome: Compiled }
  /**
   * A worker had a job. `queued` counts who waited when the job came, itself included. A job whose worker
   * was lost has a second line, for the worker that had it next.
   */
  | {
      readonly event: "sandbox"
      /** Its place in COMPILER_URL, from 1. */
      readonly worker: number
      readonly workersUp: number
      readonly queued: number
      readonly waitMs: number
      readonly compileMs: number
      /**
       * "lost": the worker went away before it answered. "failed": it was too slow, busy with somebody
       * else's jobs, or broken. "left": nobody waited any more.
       */
      readonly outcome: Compiled | "lost" | "failed" | "left"
    }
  | { readonly event: "compile-refused"; readonly purpose: Purpose; readonly reason: ExecutionRefused["reason"] }
  | {
      readonly event: "evidence-rejected"
      readonly kind: Step["_tag"]
      readonly reason: EvidenceRejected["reason"] | "malformed"
    }

export const measure = ({ event, ...values }: Measured): Effect.Effect<void> =>
  Effect.logInfo(event).pipe(Effect.annotateLogs(values))
