/**
 * Execution service: compile admission and check preparation. Technology-neutral; the
 * technology's harness plans units, the Compiler port compiles them.
 *
 * Admission, in order, for every unit:
 *   technology has a compile profile (else "unsupported")
 *   -> SourcePolicy (else "source-policy")
 *   -> cache key = contentDigest(canonical BuildUnit); ArtifactStore hit: done, no queue,
 *      no rate-limit charge
 *   -> per-user token bucket on misses (burst 6, 1 per 5 s) (else "rate-limited")
 *   -> in-flight map by key: identical concurrent requests share one compile
 *   -> Semaphore(COMPILE_CONCURRENCY) with at most COMPILE_QUEUE waiters (else "busy")
 *   -> Compiler.compile with COMPILE_TIMEOUT_MS
 *   -> ArtifactStore.put only when isCacheable(output): compiled, compile failed, or the
 *      deterministic limits (output, pids). cpu, memory and wall outcomes go back to the
 *      learner uncached; an app-side timeout is CompilerUnavailable, never cached either.
 *   -> compile_jobs row (user, key, artifact, purpose, step, outcome, cached): audit trail AND
 *      ownership, so GET /api/artifacts/<id> serves only artifacts the user's requests produced.
 * prepareCheck additionally loads the step's checks from the Catalog (never from the client),
 * asks harness.planCheck, compiles every unit, and issues a CheckTicket bound to the user, the
 * step and the exercise fingerprint.
 */
import { Effect, Layer } from "effect"
import { Execution } from "./services.ts"

export const ExecutionLive: Layer.Layer<Execution> = Layer.effect(Execution, Effect.die("not implemented"))
