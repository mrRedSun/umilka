/**
 * Technology -> Course -> Module -> Lesson -> Step.
 *
 * Courses are content-as-code. The content CLI compiles `courses/` into one CourseBundle per
 * course at build time; the web server decodes the bundles with these schemas at boot and
 * indexes them into a Catalog. Every read path uses the CourseIndex; nothing else looks
 * content up ad hoc.
 */
import { type Result, Schema } from "effect"
import { Doc } from "./doc.ts"
import { CourseId, Digest, LessonId, ModuleId, StepId, TechnologyId } from "./ids.ts"
import type { ContentProblem } from "./steps/kind.ts"
import { type Step, type StepKindTag, StepSchema } from "./steps/registry.ts"

export const License = Schema.Literals(["CC-BY-4.0", "Apache-2.0", "MIT", "original"])

/** Course-level attribution. Rendered on the course page and summarized in NOTICE. */
export const Attribution = Schema.Struct({
  source: Schema.Struct({
    title: Schema.NonEmptyString,
    url: Schema.String.pipe(Schema.check(Schema.isPattern(/^https:\/\//))),
    /** Upstream commit the adaptation is based on, so "what changed upstream" is answerable. */
    commit: Schema.String.pipe(Schema.check(Schema.isPattern(/^[0-9a-f]{40}$/))),
  }),
  prose: License,
  code: License,
  /** CC BY 4.0 3(a)(1)(A)(i): the creator as the source names them. */
  creator: Schema.NonEmptyString,
  /** Free text: what this course changed relative to the source. */
  changes: Schema.NonEmptyString,
})
export type Attribution = typeof Attribution.Type

/**
 * Per-lesson attribution: which upstream page each adapted step comes from, and how it changed.
 * A step listed in no entry is original to this course and is labelled as such; nothing
 * original is ever attributed upstream.
 */
export const AdaptedFrom = Schema.Struct({
  /** Path in the upstream repository, e.g. "src/types-and-values/arithmetic.md". */
  path: Schema.NonEmptyString,
  /** The upstream page's own copyright notice, verbatim (CC BY 4.0 3(a)(1)(A)(ii)). */
  copyright: Schema.NonEmptyString,
  /** The upstream page's licence: its SPDX header, or the upstream README rule when it has none. */
  license: License,
  /** The steps of this lesson adapted from that page. */
  steps: Schema.NonEmptyArray(StepId),
  /** CC BY 4.0 3(a)(1)(B): that we changed it, and how. */
  changes: Schema.NonEmptyString,
})
export type AdaptedFrom = typeof AdaptedFrom.Type

export const Lesson = Schema.Struct({
  id: LessonId,
  title: Schema.NonEmptyString,
  minutes: Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 5, maximum: 45 }))),
  objectives: Schema.Array(Schema.NonEmptyString),
  adaptedFrom: Schema.Array(AdaptedFrom),
  /** Every step is original. Exactly one of `original` and a non-empty adaptedFrom holds. */
  original: Schema.Boolean,
  steps: Schema.NonEmptyArray(StepSchema),
})
export type Lesson = typeof Lesson.Type

export const Module = Schema.Struct({
  id: ModuleId,
  title: Schema.NonEmptyString,
  summary: Schema.String,
  lessons: Schema.NonEmptyArray(Lesson),
})
export type Module = typeof Module.Type

export const Course = Schema.Struct({
  id: CourseId,
  technology: TechnologyId,
  title: Schema.NonEmptyString,
  /** SemVer of the content, shown to learners. Progress logic ignores it. */
  version: Schema.String,
  summary: Doc,
  attribution: Schema.NullOr(Attribution),
  modules: Schema.NonEmptyArray(Module),
})
export type Course = typeof Course.Type

/**
 * course.lock.json: committed next to course.yaml, rewritten by `content lock`. Every step id
 * that was ever published, its kind, its fingerprint, and whether it is retired. Ids are never
 * deleted from the lock, so a retired id can never be reused.
 */
export const CourseLock = Schema.Struct({
  course: CourseId,
  version: Schema.String,
  steps: Schema.Record(
    StepId,
    Schema.Struct({
      kind: Schema.String,
      fingerprint: Digest,
      status: Schema.Literals(["active", "retired"]),
    }),
  ),
})
export type CourseLock = typeof CourseLock.Type

/** The build output for one course. `format` lets a future bundle shape be rejected loudly at boot. */
export const CourseBundle = Schema.Struct({
  format: Schema.Literal(1),
  course: Course,
  /** Content hash of the course sources, for the footer and the logs. */
  digest: Digest,
})
export type CourseBundle = typeof CourseBundle.Type

export interface StepLocation {
  readonly module: Module
  readonly lesson: Lesson
  readonly step: Step
  /** Position in the course-wide flattened order; drives prev/next and resume. */
  readonly ordinal: number
}

export interface LessonLocation {
  readonly module: Module
  readonly lesson: Lesson
  readonly ordinal: number
}

/** Read model for one course. Built once at boot; immutable; every lookup is O(1). */
export interface CourseIndex {
  readonly course: Course
  readonly lessons: ReadonlyMap<LessonId, LessonLocation>
  readonly steps: ReadonlyMap<StepId, StepLocation>
  readonly order: ReadonlyArray<StepId>
  readonly kinds: ReadonlyMap<StepId, StepKindTag>
}

export type Catalog = ReadonlyMap<CourseId, CourseIndex>

/**
 * Enforces cross-file invariants Schema cannot see per file: unique module, lesson and step ids
 * within the course, and every code block using the course technology. Runs in the content CLI
 * (fails the build) and again at boot (fails startup).
 */
export const indexCourse = (_course: Course): Result.Result<CourseIndex, ReadonlyArray<ContentProblem>> => {
  throw new Error("not implemented")
}
