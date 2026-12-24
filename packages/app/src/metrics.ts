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
  /** A program was compiled. `queued` counts who waited when it came, itself included. */
  | {
      readonly event: "sandbox"
      readonly queued: number
      readonly waitMs: number
      readonly compileMs: number
      /** "failed": the sandbox was busy, away or too slow. "left": nobody waited any more. */
      readonly outcome: Compiled | "failed" | "left"
    }
  | { readonly event: "compile-refused"; readonly purpose: Purpose; readonly reason: ExecutionRefused["reason"] }
  | {
      readonly event: "evidence-rejected"
      readonly kind: Step["_tag"]
      readonly reason: EvidenceRejected["reason"] | "malformed"
    }

export const measure = ({ event, ...values }: Measured): Effect.Effect<void> =>
  Effect.logInfo(event).pipe(Effect.annotateLogs(values))
