/**
 * Step-kind extension point.
 *
 * A step kind is ONE value (`defineStepKind`) that owns everything kind-specific on the
 * domain side: how it is authored, what the browser may see, what the learner can do
 * (evidence), what is remembered (state), what the learner is told (feedback), and the
 * completion rule (apply + status). The generic layers (bundle loading, server functions, SQLite,
 * progress roll-ups) see only JSON in, JSON out through `StepBehavior`.
 *
 * Adding a kind (Video is the planned one, see docs/DESIGN.md) is: one file here implementing
 * this interface, one registry line, one renderer, one renderer-map line. The renderer map is
 * `{ [K in StepKindTag]: StepRenderer<K> }`, so forgetting the renderer fails tsc. No migration
 * (state is a JSON column), no new endpoint (evidence has one generic endpoint), no compiler change
 * (raw step normalization is kind-agnostic, see docs/COURSE-FORMAT.md).
 */
import { Context, Effect, Option, Schema, SchemaGetter, SchemaIssue } from "effect"
import type { CheckResult, CheckSpec, CodeBlock, Diagnostic, ExecOutcome, SourceFiles } from "../code.ts"
import { Doc } from "../doc.ts"
import type { CheckTicketId, CourseId, Digest, StepId } from "../ids.ts"
import type { Technology } from "../technology.ts"

// ---------------------------------------------------------------------------------------------
// Status

/** Milliseconds since the epoch. The domain never reads a clock; callers pass the time in. */
export const Timestamp = Schema.Int
export type Timestamp = typeof Timestamp.Type

/** The earlier of two times, where null means "not yet". Keeps folds independent of order. */
export const earliest = (recorded: Timestamp | null, now: Timestamp): Timestamp =>
  recorded === null ? now : Math.min(recorded, now)

/** Status a kind's own rule can produce under the CURRENT content. */
export const KindStatus = Schema.TaggedUnion({
  NotStarted: {},
  InProgress: {},
  Completed: { at: Timestamp, assisted: Schema.Boolean },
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
  Completed: { at: Timestamp, assisted: Schema.Boolean },
  Outdated: { completedAt: Timestamp },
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

/**
 * Ticket lookup, scoped by the app to the requesting principal and the course being recorded.
 * Another learner's ticket, or one from a course that happens to share a step id, reads as none.
 */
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
    /**
     * The same, cut at the one `## <heading>` of the text, which is in neither part. Without that
     * heading everything is `after` it.
     */
    readonly compileParts: (
      markdown: string,
      heading: string,
    ) => Effect.Effect<{ readonly before: Doc; readonly after: Doc }, SchemaIssue.Issue>
  }
>()("app/MarkdownCompiler") {}

/** The Technology of the course currently being compiled. Provided per course by the content CLI. */
export class CourseTechnology extends Context.Service<CourseTechnology, Technology>()("app/CourseTechnology") {}

/** Author code that did not build. `limit` names the limit when the compiler was stopped before it could say. */
export interface NotBuilt {
  readonly _tag: "NotBuilt"
  readonly diagnostics: ReadonlyArray<Diagnostic>
  readonly limit: string | null
}

/** Why it did not build, in one line. */
export const whyNotBuilt = ({ diagnostics, limit }: NotBuilt): string => {
  if (limit !== null) return `the compiler was stopped at its ${limit} limit`
  const error = diagnostics.find((diagnostic) => diagnostic.severity === "error")
  return error === undefined ? "no error given" : `${error.code ?? "error"}: ${error.message}`
}

/** Executes author code at content-build time (never learner code). Implemented by @workspace/content. */
export class ContentRunner extends Context.Service<
  ContentRunner,
  {
    /** Compiles and runs the block's program, runnable or not. */
    readonly runBlock: (
      block: CodeBlock,
    ) => Effect.Effect<NotBuilt | { readonly _tag: "Ran"; readonly exec: ExecOutcome }, ContentRunFailed>
    /** One result per check, in order. Hidden checks have a `detail` here too: the reader is the author. */
    readonly check: (
      files: SourceFiles,
      checks: ReadonlyArray<CheckSpec>,
    ) => Effect.Effect<
      NotBuilt | { readonly _tag: "Checked"; readonly results: ReadonlyArray<CheckResult> },
      ContentRunFailed
    >
  }
>()("app/ContentRunner") {}

// ---------------------------------------------------------------------------------------------
// Errors

export class EvidenceRejected extends Schema.TaggedError<EvidenceRejected>()("EvidenceRejected", {
  reason: Schema.Literals(["stale-content", "unknown-part", "no-ticket"]),
  detail: Schema.String,
}) {}

export class ContentProblem extends Schema.TaggedError<ContentProblem>()("ContentProblem", {
  /** courses/... path relative to the repo, for CLI output. */
  path: Schema.String,
  /** 1-based line in `path`, where the problem has one. */
  line: Schema.optionalKey(Schema.Int),
  /** What is wrong and how to fix it. */
  message: Schema.String,
  /** Errors fail validate and build. Warnings print; CI fails on them only with --deny-warnings. */
  severity: Schema.Literals(["error", "warning"]),
}) {}

/** The compiler or the executor failed, so nothing is known about the content. Ends the whole `verify`. */
export class ContentRunFailed extends Schema.TaggedError<ContentRunFailed>()("ContentRunFailed", {
  detail: Schema.String,
}) {}

// ---------------------------------------------------------------------------------------------
// Authoring helpers

/**
 * One thing an authoring decoder refuses. `line` counts from the start of the string being
 * decoded; the content CLI turns it into a line of the file that string came from.
 */
export const authoringIssue = (message: string, line?: number): SchemaIssue.Issue =>
  new SchemaIssue.InvalidValue(line === undefined ? { message } : { message, line })

/** Several issues at once, so an author sees every problem in one run. */
export const authoringIssues = (
  issues: readonly [SchemaIssue.Issue, ...Array<SchemaIssue.Issue>],
): SchemaIssue.Issue => (issues.length === 1 ? issues[0] : new SchemaIssue.Composite(Schema.Unknown.ast, issues))

/** The issue of one part of the value being decoded, such as one file of a directory. */
export const authoringIssueAt = (part: PropertyKey, issue: SchemaIssue.Issue): SchemaIssue.Issue =>
  new SchemaIssue.Pointer([part], issue)

/** Markdown string on disk -> Doc in the domain. Decode-only: steps are never written back. */
export const Markdown = Schema.String.pipe(
  Schema.decodeTo(Doc, {
    decode: SchemaGetter.transformEffect((md: string) => MarkdownCompiler.use((m) => m.compile(md))),
    encode: SchemaGetter.forbidden(() => "steps are content-as-code; never encoded back to disk"),
  }),
)

/** How long a step takes, when the author says so. No step is longer than the longest lesson. */
export const StepMinutes = Schema.optionalKey(
  Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 1, maximum: 45 }))),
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

/** What every compiled step has, whatever its kind. */
interface AuthoredStep<Tag extends string> {
  readonly _tag: Tag
  readonly id: StepId
  readonly title: string
  readonly minutes?: number
}

export interface Applied<State, Feedback> {
  readonly state: State
  readonly feedback: Feedback
}

export interface StepKind<
  Tag extends string,
  Authored extends AuthoredStep<Tag>,
  View extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  Evidence,
  State,
  Feedback,
> {
  readonly tag: Tag
  /** How long a step of this kind takes when its author does not say. */
  readonly usualMinutes: number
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
   * Laws, over evidence with the time the server saw it (tested per kind with Schema-derived
   * arbitraries):
   *   idempotent   applying the same evidence again, now or later, leaves the state unchanged
   *   commutative  two pieces accepted in both orders leave the same state in both orders, so
   *                two tabs racing cannot disagree
   *   monotonic    no evidence turns Completed into anything else
   * So a state holds sets, maxima and earliest times, never "the last thing that happened".
   * Must reject evidence that refers to content the step no longer has.
   */
  readonly apply: (
    step: Authored,
    state: State,
    evidence: Evidence,
    now: number,
  ) => Effect.Effect<Applied<State, Feedback>, EvidenceRejected, CheckTickets>
  /**
   * The feedback this learner has already earned, from their state and the current content: a
   * revealed hint, a question answered correctly. The page is sent with it, so a reload shows what
   * the learner had. It may hold nothing they have not been shown before.
   */
  readonly recall: (step: Authored, state: State) => ReadonlyArray<Feedback>
  /** Completion rule, part 2. Pure. Evaluated against current content on every read. */
  readonly status: (step: Authored, state: State) => KindStatus
  /**
   * Fingerprint: digest of the completion-relevant content only (exercise: checks + harness
   * version; quiz: answer keys; explainer: constant). Recorded in course.lock.json so every
   * change that can turn Completed into Outdated is visible in review. Prose edits must not
   * change it.
   */
  readonly fingerprint: (step: Authored) => Digest
  /** Every code block in the step, for the checks that treat all kinds alike. */
  readonly codeBlocks: (step: Authored) => ReadonlyArray<CodeBlock>
  /**
   * Kind-specific checks for `content verify`: every problem found, each one sentence without a
   * path. Code blocks are verified generically.
   */
  readonly verify: (step: Authored) => Effect.Effect<ReadonlyArray<string>, ContentRunFailed, ContentRunner>
}

/** What a learner sent does not decode as evidence for this kind of step. A client bug, not a refusal. */
export class MalformedEvidence extends Schema.TaggedError<MalformedEvidence>()("MalformedEvidence", {
  issue: Schema.String,
}) {}

/**
 * One step with its kind's types erased, for the generic layers. JSON in, JSON out; all
 * decoding happens inside, so the app never touches a kind's state, evidence or feedback types.
 * `stateJson` is undefined when nothing is stored yet.
 */
export interface StepBehavior<View> {
  readonly view: () => View
  /** The author's `minutes`, or the kind's usual time. */
  readonly minutes: () => number
  readonly fingerprint: () => Digest
  readonly codeBlocks: () => ReadonlyArray<CodeBlock>
  readonly verify: () => Effect.Effect<ReadonlyArray<string>, ContentRunFailed, ContentRunner>
  /**
   * Stored state that no longer decodes reads as the kind's initial state. `stateCorrupt` says so,
   * because the app must log it. Never throws.
   */
  readonly status: (stateJson: unknown) => { readonly status: KindStatus; readonly stateCorrupt: boolean }
  /** Encoded feedback, like `feedbackJson`. */
  readonly recall: (stateJson: unknown) => ReadonlyArray<unknown>
  readonly apply: (
    stateJson: unknown,
    evidenceJson: unknown,
    now: Timestamp,
  ) => Effect.Effect<
    {
      readonly stateJson: unknown
      readonly feedbackJson: unknown
      readonly status: KindStatus
      readonly stateCorrupt: boolean
    },
    EvidenceRejected | MalformedEvidence,
    CheckTickets
  >
}

/** A step kind as the registry holds it: the declaration, plus the way into the generic layers. */
export interface BoundStepKind<
  Tag extends string,
  Authored extends AuthoredStep<Tag>,
  View extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  Evidence,
  State,
  Feedback,
> extends StepKind<Tag, Authored, View, Evidence, State, Feedback> {
  readonly bind: (step: Authored) => StepBehavior<View>
}

/** The single place a kind's shape is declared, and the single place its types are erased. */
export const defineStepKind = <
  Tag extends string,
  Authored extends AuthoredStep<Tag>,
  View extends { readonly _tag: Tag; readonly id: StepId; readonly title: string },
  Evidence,
  State,
  Feedback,
>(
  kind: StepKind<Tag, Authored, View, Evidence, State, Feedback>,
): BoundStepKind<Tag, Authored, View, Evidence, State, Feedback> => {
  const decodeState = Schema.decodeUnknownOption(kind.state)
  const decodeEvidence = Schema.decodeUnknownEffect(kind.evidence)

  const readState = (stateJson: unknown): { readonly state: State; readonly stateCorrupt: boolean } => {
    if (stateJson === undefined) return { state: kind.initial, stateCorrupt: false }
    return Option.match(decodeState(stateJson), {
      onNone: () => ({ state: kind.initial, stateCorrupt: true }),
      onSome: (state) => ({ state, stateCorrupt: false }),
    })
  }

  return {
    ...kind,
    bind: (step) => ({
      view: () => kind.toView(step),
      minutes: () => step.minutes ?? kind.usualMinutes,
      fingerprint: () => kind.fingerprint(step),
      codeBlocks: () => kind.codeBlocks(step),
      verify: () => kind.verify(step),
      status: (stateJson) => {
        const { state, stateCorrupt } = readState(stateJson)
        return { status: kind.status(step, state), stateCorrupt }
      },
      recall: (stateJson) =>
        kind.recall(step, readState(stateJson).state).map((feedback) => Schema.encodeSync(kind.feedback)(feedback)),
      apply: (stateJson, evidenceJson, now) =>
        Effect.gen(function* () {
          const evidence = yield* decodeEvidence(evidenceJson).pipe(
            Effect.mapError((error) => new MalformedEvidence({ issue: error.message })),
          )
          const { state, stateCorrupt } = readState(stateJson)
          const applied = yield* kind.apply(step, state, evidence, now)
          return {
            stateJson: Schema.encodeSync(kind.state)(applied.state),
            feedbackJson: Schema.encodeSync(kind.feedback)(applied.feedback),
            status: kind.status(step, applied.state),
            stateCorrupt,
          }
        }),
    }),
  }
}
