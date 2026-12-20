/**
 * Identifiers. Every id that crosses a boundary (disk, wire, database) is a branded schema,
 * so a CheckId can never be passed where a StepId is expected.
 *
 * Content ids are authored slugs (never derived from directory names or positions), so
 * reordering, renaming a directory, or moving a step to another lesson keeps progress.
 */
import { Schema } from "effect"

const slug = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/), Schema.isMaxLength(64)),
)

export const TechnologyId = slug.pipe(Schema.brand("TechnologyId"))
export type TechnologyId = typeof TechnologyId.Type

/** Globally unique, immutable once published (the course lock enforces it). */
export const CourseId = slug.pipe(Schema.brand("CourseId"))
export type CourseId = typeof CourseId.Type

/** Unique within a course. */
export const ModuleId = slug.pipe(Schema.brand("ModuleId"))
export type ModuleId = typeof ModuleId.Type

/** Unique within a course (not just a module), so lesson URLs omit the module. */
export const LessonId = slug.pipe(Schema.brand("LessonId"))
export type LessonId = typeof LessonId.Type

/**
 * Unique within a course. Progress is keyed by (CourseId, StepId). A removed id must be
 * marked retired in course.lock.json and can never be reused.
 */
export const StepId = slug.pipe(Schema.brand("StepId"))
export type StepId = typeof StepId.Type

/** Unique within its exercise. Also the Rust module name in the generated harness, hence snake. */
export const CheckId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,47}$/)),
  Schema.brand("CheckId"),
)
export type CheckId = typeof CheckId.Type

/** Unique within its quiz step. */
export const QuestionId = slug.pipe(Schema.brand("QuestionId"))
export type QuestionId = typeof QuestionId.Type

/** Unique within its question. */
export const OptionId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]{1,16}$/)),
  Schema.brand("OptionId"),
)
export type OptionId = typeof OptionId.Type

/** Lowercase hex SHA-256. Content digests, compile cache keys, artifact ids. */
const sha256Hex = Schema.String.pipe(Schema.check(Schema.isPattern(/^[0-9a-f]{64}$/)))
export const Digest = sha256Hex.pipe(Schema.brand("Digest"))
export type Digest = typeof Digest.Type

/** Content address of a compiled WASM module: sha256(cache key). Unguessable without the source. */
export const ArtifactId = sha256Hex.pipe(Schema.brand("ArtifactId"))
export type ArtifactId = typeof ArtifactId.Type

/**
 * Server-issued, single-user handle for one prepared Check run (compile for Rust, check bundle
 * for in-browser technologies). Exercise evidence must cite one; random 128-bit, base64url.
 */
export const CheckTicketId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/)),
  Schema.brand("CheckTicketId"),
)
export type CheckTicketId = typeof CheckTicketId.Type

/** ULID. */
export const UserId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9A-HJKMNP-TV-Z]{26}$/)),
  Schema.brand("UserId"),
)
export type UserId = typeof UserId.Type

/** Compile toolchain profile understood by the sandbox, e.g. "rust-wasip1-v1". */
export const CompileProfileId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9.-]{1,48}$/)),
  Schema.brand("CompileProfileId"),
)
export type CompileProfileId = typeof CompileProfileId.Type
