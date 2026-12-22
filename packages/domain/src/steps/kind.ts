/**
 * Step-kind extension point.
 *
 * A step kind is ONE value (`defineStepKind`) that owns everything kind-specific on the
 * domain side: how it is authored, what the browser may see, what the learner can do
 * (evidence), what is remembered (state), what the learner is told (feedback), and the
 * completion rule (apply + status). The generic layers (bundle loading, server functions, SQLite,
 * progress roll-ups) see only JSON in, JSON out through `StepBehavior` (registry.ts).
 *
 * Adding a kind (Video is the planned one, see docs/DESIGN.md) is: one file here implementing
 * this interface, one registry line, one renderer, one renderer-map line. The renderer map is
 * `{ [K in StepKindTag]: StepRenderer<K> }`, so forgetting the renderer fails tsc. No migration
 * (state is a JSON column), no new endpoint (evidence has one generic endpoint), no compiler change
 * (raw step normalization is kind-agnostic, see docs/COURSE-FORMAT.md).
 */
import { Context, type Effect, type Option, Schema, SchemaGetter, type SchemaIssue } from "effect"
import type { CheckResult, CheckSpec, CodeBlock, RunOutcome, SourceFiles } from "../code.ts"
import { Doc } from "../doc.ts"
import type { CheckTicketId, CourseId, Digest, StepId } from "../ids.ts"
import type { Technology } from "../technology.ts"

// ---------------------------------------------------------------------------------------------
// Status

/** Status a kind's own rule can produce under the CURRENT content. */
export const KindStatus = Schema.TaggedUnion({
  NotStarted: {},
  InProgress: {},
  Completed: { at: Schema.Number, assisted: Schema.Boolean },
})
export type KindStatus = typeof KindStatus.Type

/**
 * Status the learner sees. `Outdated` is decided generically (progress.ts), never by a kind:
 * the step was completed once (first_completed_at is set) but its completion-relevant content
 * changed and the kind's rule no longer says Completed. Outdated counts as done in roll-ups.
 */
export const StepStatus = Schema.TaggedUnion({
  NotStarted: {},
  InProgress: {},
  Completed: { at: Schema.Number, assisted: Schema.Boolean },
  Outdated: { completedAt: Schema.Number },
})
export type StepStatus = typeof StepStatus.Type

// ---------------------------------------------------------------------------------------------
// Ports a kind may require. Declared here (pure), implemented by app / content packages.

/**
 * A prepared Check run issued by the server: which step and which check set it was prepared
 * against. Exercise evidence must cite a ticket, which binds self-reported results to a real
 * server-side preparation (compile) for this user, this step, and the current checks.
 */
export interface CheckTicket {
  readonly id: CheckTicketId
  readonly courseId: CourseId
  readonly stepId: StepId
  /** The exercise fingerprint the ticket was planned against. */
  readonly fingerprint: Digest
  readonly issuedAt: number
}

/** Ticket lookup, scoped by the app to the requesting principal (other users' tickets read as none). */
export class CheckTickets extends Context.Service<
  CheckTickets,
  {
    readonly lookup: (id: CheckTicketId) => Effect.Effect<Option.Option<CheckTicket>>
  }
>()("app/CheckTickets") {}

/** Markdown + directives -> Doc. Implemented by @workspace/content (mdast + Technology fences). Build time only. */
export class MarkdownCompiler extends Context.Service<
  MarkdownCompiler,
  {
    readonly compile: (markdown: string) => Effect.Effect<Doc, SchemaIssue.Issue>
  }
>()("app/MarkdownCompiler") {}

/** The Technology of the course currently being compiled. Provided per course by the content CLI. */
export class CourseTechnology extends Context.Service<CourseTechnology, Technology>()("app/CourseTechnology") {}

/** Executes author code at content-build time (never learner code). Implemented by the CLI. */
export class ContentRunner extends Context.Service<
  ContentRunner,
  {
    readonly runBlock: (block: CodeBlock) => Effect.Effect<RunOutcome, ContentProblem>
    readonly check: (
      files: SourceFiles,
      checks: ReadonlyArray<CheckSpec>,
    ) => Effect.Effect<ReadonlyArray<CheckResult> | "compile-failed", ContentProblem>
  }
>()("app/ContentRunner") {}

// ---------------------------------------------------------------------------------------------
// Errors

export class EvidenceRejected extends Schema.TaggedError<EvidenceRejected>()("EvidenceRejected", {
  reason: Schema.Literals(["stale-content", "unknown-part", "no-ticket", "not-applicable"]),
  detail: Schema.String,
}) {}

export class ContentProblem extends Schema.TaggedError<ContentProblem>()("ContentProblem", {
  /** courses/... path relative to the repo, for CLI output. */
  path: Schema.String,
  message: Schema.String,
  /** Errors fail validate and build. Warnings print; CI fails on them only with --deny-warnings. */
  severity: Schema.Literals(["error", "warning"]),
}) {}

// ---------------------------------------------------------------------------------------------
// Authoring helpers

/** Markdown string on disk -> Doc in the domain. Decode-only: steps are never written back. */
export const Markdown = Schema.String.pipe(
  Schema.decodeTo(Doc, {
    decode: SchemaGetter.transformEffect((md: string) => MarkdownCompiler.use((m) => m.compile(md))),
    encode: SchemaGetter.forbidden(() => "steps are content-as-code; never encoded back to disk"),
  }),
)

/**
 * Wire and storage schemas: decodable from plain JSON with no services. Their encoded side is
 * JSON-safe (it differs from the Type only by type-level brands), so a value round-trips
 * through the catalog bundle, the database and server-function responses unchanged. A per-kind
 * test checks `decode(encode(x))` equals `x` for Schema-derived arbitraries.
 */
export type Wire<A> = Schema.Codec<A, unknown>

// ---------------------------------------------------------------------------------------------
// The extension point

export interface Applied<State, Feedback> {
  readonly state: State
  readonly feedback: Feedback
}

export interface StepKind<
  Tag extends string,
  Authored extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  View extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  Evidence,
  State,
  Feedback,
> {
  readonly tag: Tag
  /**
   * Raw step on disk (COURSE-FORMAT.md normalization) -> compiled step. Content CLI only:
   * Markdown becomes Doc, check files become CheckSpecs. Never runs in the web server.
   */
  readonly authoring: Schema.Decoder<Authored, MarkdownCompiler | CourseTechnology>
  /** The compiled step as stored in the catalog bundle. The server decodes bundles with it at boot. */
  readonly step: Wire<Authored>
  /** Browser-safe projection. Must drop: answer keys, solutions, hidden check sources. */
  readonly view: Wire<View>
  readonly toView: (step: Authored) => View
  /** What the browser may assert. Decoded from unknown at the server boundary. */
  readonly evidence: Wire<Evidence>
  /** Remembered per (user, course, step). JSON column. Must decode every past version. */
  readonly state: Wire<State>
  readonly initial: State
  readonly feedback: Wire<Feedback>
  /**
   * Completion rule, part 1. Folds one piece of evidence into state.
   * Laws (tested per kind with Schema-derived arbitraries):
   *   idempotent:  apply(apply(s, e), e).state == apply(s, e).state
   *   commutative for accepted evidence (two tabs racing produce the same state)
   * Must reject evidence that refers to content the step no longer has (stale-content).
   */
  readonly apply: (
    step: Authored,
    state: State,
    evidence: Evidence,
    now: number,
  ) => Effect.Effect<Applied<State, Feedback>, EvidenceRejected, CheckTickets>
  /** Completion rule, part 2. Pure. Evaluated against current content on every read. */
  readonly status: (step: Authored, state: State) => KindStatus
  /**
   * Fingerprint: digest of the completion-relevant content only (exercise: checks + harness
   * version; quiz: answer keys; explainer: constant). Recorded in course.lock.json so every
   * change that can turn Completed into Outdated is visible in review. Prose edits must not
   * change it.
   */
  readonly fingerprint: (step: Authored) => Digest
  /** Kind-specific content checks for the CLI. Code blocks in Docs are verified generically. */
  readonly verify: (step: Authored) => Effect.Effect<void, ContentProblem, ContentRunner>
}

export type AnyStepKind = StepKind<string, any, any, any, any, any>

/** Identity with inference; the single place a kind's shape is declared. */
export const defineStepKind = <
  Tag extends string,
  Authored extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  View extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  Evidence,
  State,
  Feedback,
>(
  kind: StepKind<Tag, Authored, View, Evidence, State, Feedback>,
): StepKind<Tag, Authored, View, Evidence, State, Feedback> => kind
