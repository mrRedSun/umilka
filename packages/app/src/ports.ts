/**
 * Ports the application layer needs. Implemented in @workspace/infra (SQLite, HTTP, FS) and by
 * in-memory test layers. Ports are grouped by aggregate, not by table, so each is deep enough
 * to own its transactions: callers never coordinate two port calls for one invariant.
 */

import type {
  ArtifactId,
  BuildUnit,
  Catalog,
  CheckTicket,
  CheckTicketId,
  CourseId,
  Diagnostic,
  Digest,
  EditorSettings,
  ProgressRecord,
  Role,
  SessionMethod,
  SourceFiles,
  StepId,
  Technology,
  TechnologyId,
  UserId,
} from "@workspace/domain"
import type { Effect, Option, Redacted } from "effect"
import { Context, Schema } from "effect"

// ---------------------------------------------------------------------------------------------
// Content

/** Decoded from the catalog bundles and indexed at boot; startup fails if any bundle is invalid. */
export class Courses extends Context.Service<
  Courses,
  {
    readonly catalog: Catalog
    /** Sanitized SVG diagrams by file name (`Diagram.asset`). */
    readonly diagrams: ReadonlyMap<string, string>
  }
>()("app/Courses") {}

/** Registered technologies (composition root passes the list). */
export class Technologies extends Context.Service<
  Technologies,
  {
    readonly get: (id: TechnologyId) => Option.Option<Technology>
  }
>()("app/Technologies") {}

// ---------------------------------------------------------------------------------------------
// Accounts (users, identities, sessions, one-time links; phase 6, no adapter yet). One port: auth invariants span tables
// (e.g. "password change ends other sessions" is one transaction inside the adapter).

export interface UserRow {
  readonly id: UserId
  readonly username: string
  readonly displayName: string
  readonly passwordHash: string | null
  readonly totp: {
    readonly secret: Redacted.Redacted<Uint8Array>
    readonly enabled: boolean
    readonly lastStep: number
  } | null
  readonly role: Role
  readonly disabled: boolean
}

export interface SessionRow {
  readonly tokenHash: Digest
  readonly userId: UserId
  readonly method: SessionMethod
  readonly expiresAt: number
}

export type LinkPurpose = "invite" | "reset" | "setup"

export interface LinkRow {
  readonly tokenHash: Digest
  readonly purpose: LinkPurpose
  readonly userId: UserId | null
  readonly role: Role | null
  readonly expiresAt: number
  readonly usedAt: number | null
}

export class AccountStore extends Context.Service<
  AccountStore,
  {
    readonly userById: (id: UserId) => Effect.Effect<Option.Option<UserRow>>
    readonly userByUsername: (username: string) => Effect.Effect<Option.Option<UserRow>>
    readonly userByIdentity: (provider: string, subject: string) => Effect.Effect<Option.Option<UserRow>>
    readonly createUser: (u: Omit<UserRow, "id">) => Effect.Effect<UserRow, UsernameTaken>
    readonly linkIdentity: (userId: UserId, provider: string, subject: string) => Effect.Effect<void, IdentityTaken>
    readonly unlinkIdentity: (userId: UserId, provider: string, subject: string) => Effect.Effect<void>
    /** Sets the hash and deletes every session of the user except `keep` (null = all). Atomic. */
    readonly setPassword: (userId: UserId, hash: string, keep: Digest | null) => Effect.Effect<void>
    /** Compare-and-set on lastStep so a TOTP code is accepted at most once. */
    readonly acceptTotpStep: (userId: UserId, step: number) => Effect.Effect<boolean>
    readonly setTotp: (userId: UserId, totp: UserRow["totp"]) => Effect.Effect<void>
    readonly setDisabled: (userId: UserId, disabled: boolean) => Effect.Effect<void>
    readonly createSession: (s: SessionRow) => Effect.Effect<void>
    readonly sessionByHash: (hash: Digest) => Effect.Effect<Option.Option<SessionRow>>
    readonly deleteSession: (hash: Digest) => Effect.Effect<void>
    readonly createLink: (l: LinkRow) => Effect.Effect<void>
    /** Marks used and returns it iff unused and unexpired. Atomic (single UPDATE ... RETURNING). */
    readonly consumeLink: (hash: Digest, purpose: LinkPurpose, now: number) => Effect.Effect<Option.Option<LinkRow>>
    readonly countAdmins: Effect.Effect<number>
  }
>()("app/AccountStore") {}

/**
 * The one account operation that exists before accounts do: the development learner's row, which
 * progress, drafts and settings point at. Separate from AccountStore so that phase 6 adds an
 * adapter instead of finishing a half-written one.
 */
export class LearnerDirectory extends Context.Service<
  LearnerDirectory,
  {
    /** The learner with this username, created with role "user" when there is none. */
    readonly ensure: (learner: { readonly username: string; readonly displayName: string }) => Effect.Effect<UserId>
  }
>()("app/LearnerDirectory") {}

export class UsernameTaken extends Schema.TaggedError<UsernameTaken>()("UsernameTaken", {}) {}
export class IdentityTaken extends Schema.TaggedError<IdentityTaken>()("IdentityTaken", {}) {}

// ---------------------------------------------------------------------------------------------
// Learning (progress records, drafts, check tickets, check attempts, editor settings)

export interface ProgressKey {
  readonly userId: UserId
  readonly courseId: CourseId
  readonly stepId: StepId
}

/** `savedAt` is the server's clock. The browser compares it with what its crash buffer was based on. */
export interface StoredDraft {
  readonly files: SourceFiles
  readonly savedAt: number
}

export class LearningStore extends Context.Service<
  LearningStore,
  {
    readonly records: (
      userId: UserId,
      courseId: CourseId,
      steps?: ReadonlyArray<StepId>,
    ) => Effect.Effect<ReadonlyMap<StepId, ProgressRecord>>
    /**
     * Read-modify-write in ONE `BEGIN IMMEDIATE` transaction. `f` is the pure domain transition.
     * Two tabs serialize here; kind laws make the result order-independent.
     */
    readonly modify: <A, E, R>(
      key: ProgressKey,
      f: (current: ProgressRecord | undefined) => Effect.Effect<readonly [next: ProgressRecord, result: A], E, R>,
    ) => Effect.Effect<A, E, R>
    readonly drafts: (
      userId: UserId,
      courseId: CourseId,
      steps: ReadonlyArray<StepId>,
    ) => Effect.Effect<ReadonlyMap<StepId, StoredDraft>>
    readonly saveDraft: (key: ProgressKey, files: SourceFiles) => Effect.Effect<StoredDraft>
    /** Gives the ticket its random id and time. Prunes expired tickets, so the table stays bounded. */
    readonly issueTicket: (userId: UserId, ticket: Omit<CheckTicket, "id" | "issuedAt">) => Effect.Effect<CheckTicket>
    /** None for another learner's ticket and for one older than `ticketLifetimeMs`. */
    readonly ticket: (userId: UserId, id: CheckTicketId) => Effect.Effect<Option.Option<CheckTicket>>
    /**
     * Bounded history (last 20 per user and step). One attempt per ticket: evidence sent twice is
     * still one check run. Called inside `modify`, it joins that transaction.
     */
    readonly recordAttempt: (
      key: ProgressKey,
      ticket: CheckTicketId,
      passed: number,
      total: number,
    ) => Effect.Effect<void>
    readonly editorSettings: (userId: UserId) => Effect.Effect<Option.Option<EditorSettings>>
    readonly saveEditorSettings: (userId: UserId, settings: EditorSettings) => Effect.Effect<void>
  }
>()("app/LearningStore") {}

/** How long a check run may take from its ticket to its results. */
export const ticketLifetimeMs = 24 * 60 * 60 * 1000
export const attemptsKept = 20
export const compileJobsKeptMs = 90 * 24 * 60 * 60 * 1000

// ---------------------------------------------------------------------------------------------
// Execution

/**
 * Limits the sandbox enforces. Only one is a property of the source alone:
 *   output  one output file or the diagnostics passed a byte cap: exact, deterministic
 *   pids    rustc could not start a thread or process; the dev jail shares one pids limit
 *           across jobs, so this depends on what else is compiling
 *   cpu     CPU seconds; close to deterministic, but a job near the limit can pass or fail
 *           depending on cache and frequency effects of the moment
 *   memory  peak memory; close to deterministic, same boundary problem
 *   wall    wall-clock time; depends on how busy the VM is
 */
export type SandboxLimit = "output" | "pids" | "cpu" | "memory" | "wall"
/** Limit outcomes safe to cache: they will happen again for the same build unit. */
export type DeterministicLimit = Extract<SandboxLimit, "output">

export type CompilerOutput =
  | { readonly _tag: "Compiled"; readonly wasm: Uint8Array; readonly warnings: ReadonlyArray<Diagnostic> }
  | { readonly _tag: "CompileFailed"; readonly diagnostics: ReadonlyArray<Diagnostic> }
  /** The sandbox stopped the job at a limit. */
  | { readonly _tag: "LimitExceeded"; readonly limit: SandboxLimit }

/**
 * What the artifact store may hold. A cpu, memory, wall or pids outcome is returned to the
 * learner ("too slow or too large to compile, try again or simplify") but never cached, so a
 * busy sandbox cannot pin a failure to a source. The per-user token bucket still charges those misses.
 */
export type CacheableOutput =
  | Extract<CompilerOutput, { readonly _tag: "Compiled" | "CompileFailed" }>
  | { readonly _tag: "LimitExceeded"; readonly limit: DeterministicLimit }

export const isCacheable = (output: CompilerOutput): output is CacheableOutput =>
  output._tag !== "LimitExceeded" || output.limit === "output"

/** The sandbox. Prod adapter: HTTPS to the compile VM. Dev adapter: same protocol to a local container. */
export class Compiler extends Context.Service<
  Compiler,
  {
    readonly compile: (unit: BuildUnit) => Effect.Effect<CompilerOutput, CompilerUnavailable | CompilerBusy>
  }
>()("app/Compiler") {}

/** The sandbox's own queue is full. */
export class CompilerBusy extends Schema.TaggedError<CompilerBusy>()("CompilerBusy", {}) {}

export class CompilerUnavailable extends Schema.TaggedError<CompilerUnavailable>()("CompilerUnavailable", {
  detail: Schema.String,
}) {}

/** CacheableOutput with the wasm bytes replaced by their content address. */
export type CachedOutput =
  | { readonly _tag: "Compiled"; readonly artifactId: ArtifactId; readonly warnings: ReadonlyArray<Diagnostic> }
  | Exclude<CacheableOutput, { readonly _tag: "Compiled" }>

/**
 * Content-addressed compile outputs keyed by cache key: wasm bytes, compile failures and
 * the deterministic output limit only (the type refuses the rest). Disk-backed, byte-bounded
 * LRU (evicts on put; no background sweeper).
 */
export class ArtifactStore extends Context.Service<
  ArtifactStore,
  {
    readonly lookup: (key: Digest) => Effect.Effect<Option.Option<CachedOutput>>
    readonly put: (key: Digest, output: CacheableOutput) => Effect.Effect<CachedOutput>
    readonly read: (id: ArtifactId) => Effect.Effect<Option.Option<Uint8Array>>
  }
>()("app/ArtifactStore") {}

/**
 * compile_jobs: one row per compile request, hit or miss. The audit trail for the sandbox, and
 * the ownership record behind artifact downloads. Holds no source text.
 */
export class CompileLog extends Context.Service<
  CompileLog,
  {
    readonly record: (job: {
      readonly userId: UserId
      readonly cacheKey: Digest
      readonly artifactId: ArtifactId | null
      readonly purpose: "run" | "check"
      readonly courseId: CourseId | null
      readonly stepId: StepId | null
      readonly outcome: "compiled" | "compile-failed" | "limit-exceeded" | "refused"
      readonly cached: boolean
      readonly ms: number
    }) => Effect.Effect<void>
    readonly owns: (userId: UserId, artifactId: ArtifactId) => Effect.Effect<boolean>
  }
>()("app/CompileLog") {}

// ---------------------------------------------------------------------------------------------
// Cross-cutting

export type AuditAction =
  | "sign-in"
  | "sign-in-failed"
  | "sign-out"
  | "password-changed"
  | "password-reset"
  | "totp-enabled"
  | "totp-disabled"
  | "identity-linked"
  | "identity-unlinked"
  | "invite-created"
  | "invite-accepted"
  | "reset-created"
  | "user-disabled"
  | "setup-completed"

export class AuditLog extends Context.Service<
  AuditLog,
  {
    /** `detail` must never contain tokens, passwords, codes, or query strings (type: no free-form strings). */
    readonly record: (e: {
      readonly action: AuditAction
      readonly actor: UserId | null
      readonly subject: UserId | null
      readonly network: string // client IP truncated to /24 or /64
      readonly detail: Readonly<Record<string, string | number | boolean>>
    }) => Effect.Effect<void>
  }
>()("app/AuditLog") {}

/** `burst` actions at once, then one every `refillMs`. */
export interface TokenBucket {
  readonly burst: number
  readonly refillMs: number
}

/**
 * Bounded in-memory limiter tables (LRU-capped), single app instance. The caller brings the
 * policy; the adapter only counts. Sign-in backoff joins in phase 6.
 */
export class RateLimits extends Context.Service<
  RateLimits,
  {
    /** Fails when the key is over budget, saying how long to wait. */
    readonly take: (bucket: "compile-user", key: string, policy: TokenBucket) => Effect.Effect<void, RateLimited>
  }
>()("app/RateLimits") {}

export class RateLimited extends Schema.TaggedError<RateLimited>()("RateLimited", { retryAfterMs: Schema.Number }) {}
