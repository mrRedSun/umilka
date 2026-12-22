/**
 * Content-as-code compiler and the content CLI. Build time only: the web server never parses
 * YAML or Markdown; it decodes the bundles this package writes (CourseBundle).
 *
 * Pipeline per course (docs/COURSE-FORMAT.md):
 *   course.yaml -> modules (NN-*\/module.yaml, ordered by NN) -> lessons (NN-*\/lesson.yaml)
 *   -> steps (NN-*.md | NN-*.yaml | NN-*\/step.yaml) -> RawStep normalization (kind-agnostic)
 *   -> Schema.decodeUnknownEffect(StepAuthoring) with MarkdownCompiler + CourseTechnology
 *   -> indexCourse (cross-file invariants) -> lock rules -> CourseBundle (encoded with Course).
 */

import type { ContentProblem, Course, CourseBundle, CourseLock, Lesson, Technology } from "@workspace/domain"
import type { Effect } from "effect"

/**
 * Kind-agnostic normalization of one step on disk into the object its kind schema decodes:
 *   NN-slug.md        front matter fields + { body: <Markdown after the front matter> }
 *   NN-slug.yaml      YAML fields
 *   NN-slug/          step.yaml fields + { <stem>: <text> } for each top-level *.md
 *                     + { <dir>: { <relative path>: <text> } } for each subdirectory
 * `kind` becomes `_tag`. Unknown top-level files are errors (typos do not vanish). Binary
 * files, symlinks, files over 64 KiB and paths leaving the step directory are errors.
 */
export interface RawStep {
  readonly path: string
  readonly fields: Readonly<Record<string, unknown>>
}

export interface CompileOptions {
  /** The `courses/` directory. */
  readonly root: string
  readonly technologies: ReadonlyArray<Technology>
}

/** Every course under `root`, compiled, indexed and checked against its lock. */
export declare const compileCourses: (
  options: CompileOptions,
) => Effect.Effect<ReadonlyArray<CourseBundle>, ReadonlyArray<ContentProblem>>

/**
 * Practice density (docs/COURSE-FORMAT.md, "Practice"). A practice step is an exercise or a quiz.
 *   error    three or more explainers in a row anywhere in a lesson
 *   error    fewer than two exercises in a lesson
 *   warning  two explainers in a row (allowed, but one is the norm)
 *   warning  a lesson that ends with an explainer
 *   warning  `minutes` outside 10 to 30 (the schema allows 5 to 45)
 * Pure, so the rule table is unit-tested directly.
 */
export declare const practiceRules: (lesson: Lesson, path: string) => ReadonlyArray<ContentProblem>

/**
 * Licence rules (docs/COURSE-FORMAT.md, "Attribution and licences"). All errors:
 *   - a lesson in a course with attribution has neither a non-empty adaptedFrom nor original: true
 *   - an adaptedFrom entry names a step that is not in the lesson, or lacks copyright or licence
 *   - in an adapted step, a code file or code block (starter, solution, check code, explainer
 *     and quiz code) carries neither the upstream header plus a change notice
 *     ("Modified from Comprehensive Rust (<path>): <what changed>" or "Unmodified from ...")
 *     nor the line "Original to this course."
 *   - upstream headers must be complete: the full Apache block for code from upstream .rs files,
 *     the two-line Copyright and SPDX header for code from upstream Markdown blocks
 *   - an original step carries an upstream header (it would be misattributed)
 *   - NOTICE differs from what `notice` would write
 * Expected-output files (`checks/*.out`) are data, not code, and are exempt.
 */
export declare const licenceRules: (course: Course, path: string) => ReadonlyArray<ContentProblem>

/**
 * `content upstream` (network, read-only, CI only): fetches the pinned upstream commit and
 * checks every adaptedFrom path exists, its copyright and licence match the page header (or the
 * upstream README rule where a page has none), and every "Unmodified" code block is byte-equal
 * to upstream. "Modified" notices are reviewed by people; the tool shows the diff.
 */
export declare const checkUpstream: (course: Course) => Effect.Effect<ReadonlyArray<ContentProblem>>

/**
 * Lock rules (`check-lock` and `build`):
 *   - every step on disk has an active entry with the same kind (a kind change needs a new id)
 *   - an active id missing on disk is an error until `content lock --retire <id>` marks it retired
 *   - a retired id never reappears; entries are never deleted
 *   - any fingerprint change, added step or retirement requires `version` to be bumped
 *     (minor for fingerprint changes and additions, major for retirements)
 */
export declare const checkLock: (course: Course, lock: CourseLock) => ReadonlyArray<ContentProblem>
export declare const nextLock: (course: Course, lock: CourseLock | null, retire: ReadonlyArray<string>) => CourseLock

/**
 * `content <command>` (bin: apps/web/scripts/content.ts, which passes the technology registry):
 *   validate     compile every course; print every ContentProblem with its path; exit 1 on any.
 *   verify       validate, then run AUTHOR code through the compiler (dev sandbox or the
 *                compiler container in CI) and the Node WasiExecutor from @workspace/runner:
 *                  - every runnable code block meets its expectation
 *                  - every exercise solution passes ALL checks; every starter does NOT
 *                  - does-it-compile answers agree with rustc; predict-output answers equal stdout
 *                Bounded parallelism; cached by BuildUnit digest like the server.
 *   lock         rewrite course.lock.json (`--retire <step-id>` to retire a removed step).
 *   check-lock   the lock rules above, without writing.
 *   notice       regenerate NOTICE from course and lesson attribution (`--check` in CI).
 *   upstream     the upstream checks above (network; CI).
 *   build        validate + check-lock, then write <out>/<course-id>.json bundles.
 *   new          scaffold a step: `content new <kind> <lesson-dir> <slug>` with the next NN-.
 * CI runs validate, check-lock, notice --check, upstream, verify. The image build runs build.
 * Learner code never runs here or anywhere on a server.
 */
export type ContentCommand = "validate" | "verify" | "lock" | "check-lock" | "notice" | "upstream" | "build" | "new"

export declare const runCli: (
  argv: ReadonlyArray<string>,
  technologies: ReadonlyArray<Technology>,
) => Effect.Effect<void, ReadonlyArray<ContentProblem>>
