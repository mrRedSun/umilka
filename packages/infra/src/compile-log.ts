/** compile_jobs: the sandbox audit trail and who may download which artifact. */
import { CompileLog, compileJobsKeptMs } from "@workspace/app"
import { Clock, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

export const CompileLogSql: Layer.Layer<CompileLog, never, SqlClient.SqlClient> = Layer.effect(
  CompileLog,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return CompileLog.of({
      record: (job) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          yield* sql`DELETE FROM compile_jobs WHERE at < ${now - compileJobsKeptMs}`
          yield* sql`
            INSERT INTO compile_jobs (at, user_id, cache_key, artifact_id, purpose, course_id, step_id, outcome, cached, ms)
            VALUES (${now}, ${job.userId}, ${job.cacheKey}, ${job.artifactId}, ${job.purpose}, ${job.courseId},
                    ${job.stepId}, ${job.outcome}, ${job.cached ? 1 : 0}, ${Math.round(job.ms)})`
        }).pipe(sql.withTransaction, Effect.orDie),
      owns: (userId, artifactId) =>
        sql`SELECT 1 FROM compile_jobs WHERE user_id = ${userId} AND artifact_id = ${artifactId} LIMIT 1`.pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        ),
    })
  }),
)
