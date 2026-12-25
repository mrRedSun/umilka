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
  CodeFile,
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
    /** Of each course's sources, as its bundle says. */
    readonly digests: ReadonlyMap<CourseId, Digest>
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
// Accounts (users, sessions, one-time links). One port, because the rules span tables: a password
// change and the end of the other sessions are one transaction, inside the adapter. Every method
// that acts on something read earlier says what it saw, and does nothing when that has changed.

export interface UserRow {
  readonly id: UserId
  readonly username: string
  readonly displayName: string
  /** Null: this account has no password, so none can be right. */
  readonly passwordHash: string | null
  /** Null: none. Not enabled: a secret was offered and no code from it confirmed yet. */
  readonly totp: { readonly enabled: boolean; readonly sealedSecret: Uint8Array } | null
  readonly role: Role
  readonly disabled: boolean
}

export interface NewSession {
  readonly tokenHash: Digest
  readonly method: SessionMethod
  readonly expiresAt: number
  /** The session this browser had before. It ends. */
  readonly replaces: Digest | null
}

/** `invite` and `setup` make an account; `setup` makes the first admin. `reset` sets a password. */
export type LinkPurpose = "invite" | "reset" | "setup"

export interface NewLink {
  readonly tokenHash: Digest
  readonly purpose: LinkPurpose
  /** The account a reset link is for. */
  readonly userId: UserId | null
  /** The role an invite or setup link gives. */
  readonly role: Role | null
  readonly createdBy: UserId | null
  readonly expiresAt: number
}

/** Somebody at an identity provider. `provider` is its issuer. Never an email address or a name. */
export interface Identity {
  readonly provider: string
  readonly subject: string
}

/** What gets somebody in: `provider` is the one identity provider in use, if any. */
export interface WaysIn {
  readonly provider: string | null
  readonly password: boolean
}

/** Part of a list, and how long all of it is. */
export interface Listed<A> {
  readonly rows: ReadonlyArray<A>
  readonly total: number
}

export interface UserListed extends Omit<UserRow, "passwordHash" | "totp"> {
  readonly hasPassword: boolean
  readonly totpOn: boolean
  /** Linked to an identity of the provider in use. */
  readonly linked: boolean
  readonly createdAt: number
}

export interface InviteListed {
  readonly tokenHash: Digest
  readonly role: Role
  /** Null: the server's owner, or somebody who is gone. */
  readonly createdBy: string | null
  readonly createdAt: number
  readonly expiresAt: number
}

export class AccountStore extends Context.Service<
  AccountStore,
  {
    readonly userByUsername: (username: string) => Effect.Effect<Option.Option<UserRow>>
    readonly userById: (id: UserId) => Effect.Effect<Option.Option<UserRow>>
    /** The account behind an unexpired session, unless it is disabled. One short read. */
    readonly bySession: (
      tokenHash: Digest,
    ) => Effect.Effect<
      Option.Option<Pick<UserRow, "id" | "username" | "displayName" | "role"> & { method: SessionMethod }>
    >

    /**
     * Opens a session for an account whose password was checked against `seen`. False, and no
     * session, when it has since been disabled, or its password or TOTP has changed.
     */
    readonly openSession: (session: NewSession, seen: UserRow) => Effect.Effect<boolean>
    /** Opens a session for whoever has this identity. None, and no session, for nobody and for a disabled account. */
    readonly openIdentitySession: (session: NewSession, identity: Identity) => Effect.Effect<Option.Option<UserId>>
    /** Whose session it was. */
    readonly endSession: (tokenHash: Digest) => Effect.Effect<Option.Option<UserId>>
    readonly endOtherSessions: (userId: UserId, keep: Digest) => Effect.Effect<void>
    readonly otherSessions: (userId: UserId, keep: Digest) => Effect.Effect<number>

    /**
     * A new setup link ends the ones before it, and so does a new reset link of the same account.
     * False, and no link, when `createdBy` is no longer an active admin.
     */
    readonly createLink: (link: NewLink) => Effect.Effect<boolean>
    /** Whether the link can still be used, for which account or role. Does not use it. */
    readonly findLink: (
      tokenHash: Digest,
      purpose: LinkPurpose,
    ) => Effect.Effect<Option.Option<{ readonly username: string | null; readonly role: Role | null }>>
    /**
     * Uses an invite or setup link (one UPDATE ... RETURNING), makes the account with the link's role
     * and opens its session, all or nothing: a taken name leaves the link as it was. A setup link
     * works only while there is no admin.
     */
    readonly createAccount: (
      link: { readonly tokenHash: Digest; readonly purpose: "invite" | "setup" },
      account: Pick<UserRow, "username" | "displayName"> &
        (
          | { readonly passwordHash: string; readonly identity: null }
          | { readonly passwordHash: null; readonly identity: Identity }
        ),
      session: NewSession,
    ) => Effect.Effect<UserId, LinkInvalid | UsernameTaken | IdentityTaken>
    /**
     * Uses a reset link, sets the password and ends every session of the account, all or nothing.
     * Opens `session` unless the account has TOTP on: a link alone does not replace the code.
     */
    readonly resetPassword: (
      tokenHash: Digest,
      passwordHash: string,
      session: NewSession,
    ) => Effect.Effect<{ readonly userId: UserId; readonly signedIn: boolean }, LinkInvalid>
    /** Also ends every other session and any reset link. False when the password or the session is no longer what it was. */
    readonly changePassword: (seen: UserRow, passwordHash: string, keep: Digest) => Effect.Effect<boolean>

    /** Keeps a secret that is not in use yet. False when TOTP is on: that one must be turned off first. */
    readonly offerTotp: (userId: UserId, secret: Redacted.Redacted<Uint8Array>) => Effect.Effect<boolean>
    readonly totpSecret: (seen: UserRow) => Effect.Effect<Option.Option<Redacted.Redacted<Uint8Array>>>
    /**
     * Accepts a code's time step once: it must be later than the last one accepted, for the secret in
     * `seen`. What else happens with it is one statement with that. False when nothing did.
     */
    readonly acceptTotpStep: (
      seen: UserRow,
      step: number,
      then: "sign-in" | "turn-on" | "turn-off",
    ) => Effect.Effect<boolean>
    /** Without a code: for the server's owner. */
    readonly removeTotp: (userId: UserId) => Effect.Effect<void>

    /**
     * Disabling ends every session of the account and every invite it made. With `lastAdmin`, it is
     * refused when no other admin could get in: one statement decides, so two admins who disable each
     * other at once leave one.
     */
    readonly setDisabled: (
      userId: UserId,
      disabled: boolean,
      lastAdmin: WaysIn | null,
    ) => Effect.Effect<"done" | "last-admin" | "nobody">
    /**
     * `by` is the admin who does it, and makes nobody an admin who is no active one any more. A new admin
     * needs an identity at the provider where an admin gets in no other way. Taking the role away also
     * ends every unused link the account made, and is refused like disabling.
     */
    readonly setRole: (
      userId: UserId,
      role: Role,
      by: UserId,
      admin: WaysIn,
    ) => Effect.Effect<"done" | "last-admin" | "nobody" | "not-linked" | "not-allowed">

    readonly identities: (userId: UserId) => Effect.Effect<ReadonlyArray<Identity & { readonly createdAt: number }>>
    /**
     * For the account of a session that is still live. One identity of a provider for each account, and
     * one account for each identity.
     */
    readonly linkIdentity: (
      userId: UserId,
      session: Digest,
      identity: Identity,
    ) => Effect.Effect<"linked" | "taken" | "another" | "signed-out">
    /**
     * Also ends the account's other sessions that began with single sign-on. Refused when it would
     * leave the account without a way in, or the site without an admin who has one.
     */
    readonly unlinkIdentity: (
      userId: UserId,
      identity: Identity,
      keep: Digest,
      ways: { readonly own: WaysIn; readonly admin: WaysIn },
    ) => Effect.Effect<"unlinked" | "none" | "last-way-in" | "last-admin">

    /** In the order of their usernames, after `after`. `search` is part of a username or name, in any case. */
    readonly listUsers: (
      page: { readonly after: string | null; readonly limit: number; readonly search: string | null },
      provider: string | null,
    ) => Effect.Effect<Listed<UserListed>>
    /** The ones that can still be used, newest first. */
    readonly listInvites: (limit: number) => Effect.Effect<ReadonlyArray<InviteListed>>
    /** False when there is no such invite any more. */
    readonly revokeInvite: (tokenHash: Digest) => Effect.Effect<boolean>
    /** Disabled ones count, so disabling the last admin does not open the setup. */
    readonly hasAdmin: Effect.Effect<boolean>
  }
>()("app/AccountStore") {}

/** What the browser and the provider each have to bring back. */
export interface SignOnProof {
  readonly state: string
  readonly nonce: string
  /** PKCE. */
  readonly verifier: Redacted.Redacted<string>
}

/** The provider said no, or what it sent did not pass every check. `cancelled`: whoever was asked said no. */
export class SignOnRefused extends Schema.TaggedError<SignOnRefused>()("SignOnRefused", {
  cancelled: Schema.Boolean,
}) {}
/** The provider cannot be reached, or does not know this app. */
export class SignOnUnavailable extends Schema.TaggedError<SignOnUnavailable>()("SignOnUnavailable", {}) {}

/** One OpenID Connect issuer. */
export class IdentityProvider extends Context.Service<
  IdentityProvider,
  {
    /** The issuer: the `provider` of every identity from here. */
    readonly id: string
    /** Where to send the browser. */
    readonly begin: (proof: SignOnProof) => Effect.Effect<URL, SignOnUnavailable>
    /**
     * Exchanges the code in the query the browser came back with, and checks the ID token: signature,
     * issuer, audience, times and nonce.
     */
    readonly finish: (
      query: Redacted.Redacted<string>,
      proof: SignOnProof,
    ) => Effect.Effect<Identity, SignOnRefused | SignOnUnavailable>
  }
>()("app/IdentityProvider") {}

/**
 * The development learner's row, which progress, drafts and settings point at. All that mode needs
 * of accounts.
 */
export class LearnerDirectory extends Context.Service<
  LearnerDirectory,
  {
    /** The learner with this username, created with role "user" when there is none. */
    readonly ensure: (learner: { readonly username: string; readonly displayName: string }) => Effect.Effect<UserId>
  }
>()("app/LearnerDirectory") {}

/** Only a person holding a link that works is ever told this. */
export class UsernameTaken extends Schema.TaggedError<UsernameTaken>()("UsernameTaken", {}) {}
/** Another account is linked to it. */
export class IdentityTaken extends Schema.TaggedError<IdentityTaken>()("IdentityTaken", {}) {}
/** Never made, used, expired or for something else: all the same. */
export class LinkInvalid extends Schema.TaggedError<LinkInvalid>()("LinkInvalid", {}) {}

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
    readonly records: (userId: UserId, courseId: CourseId) => Effect.Effect<ReadonlyMap<StepId, ProgressRecord>>
    /** Everything the learner has done, by course, in one read. */
    readonly allRecords: (userId: UserId) => Effect.Effect<ReadonlyMap<CourseId, ReadonlyMap<StepId, ProgressRecord>>>
    /** When the learner last saved a draft in each course. */
    readonly draftTimes: (userId: UserId) => Effect.Effect<ReadonlyMap<CourseId, number>>
    /** The courses the learner has joined and not left, and since when. */
    readonly enrolments: (userId: UserId) => Effect.Effect<ReadonlyMap<CourseId, number>>
    /** Again after leaving: the time of the first joining stays. */
    readonly join: (userId: UserId, courseId: CourseId) => Effect.Effect<void>
    /** Takes nothing else away. Does nothing for a course that is not joined. */
    readonly leave: (userId: UserId, courseId: CourseId) => Effect.Effect<void>
    /**
     * Read-modify-write in ONE `BEGIN IMMEDIATE` transaction. `f` is the pure domain transition.
     * Two tabs serialize here; kind laws make the result order-independent. It joins the course too.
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
    /** Joins the course too, in the same transaction. */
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

// ---------------------------------------------------------------------------------------------
// What admins see of learning. Reads only, of many learners at once. Each method takes the same number
// of queries for one learner and course as for all of them.

/** Whose rows, and in which course. Null leaves nothing out. */
export interface ReportScope {
  readonly users: ReadonlyArray<UserId> | null
  readonly courseId: CourseId | null
}

export interface Enrolment {
  readonly userId: UserId
  readonly courseId: CourseId
  readonly joinedAt: number
  /** Null: joined now. */
  readonly leftAt: number | null
}

/** Somebody who has joined a course, whether or not they have left it since. */
export interface EnrolledLearner extends Omit<Enrolment, "courseId"> {
  readonly username: string
  readonly displayName: string
  readonly disabled: boolean
}

export type ByLearnerAndCourse<A> = ReadonlyMap<UserId, ReadonlyMap<CourseId, A>>

export class LearnerReports extends Context.Service<
  LearnerReports,
  {
    readonly enrolments: (scope: ReportScope) => Effect.Effect<ReadonlyArray<Enrolment>>
    readonly records: (scope: ReportScope) => Effect.Effect<ByLearnerAndCourse<ReadonlyMap<StepId, ProgressRecord>>>
    /** When each learner last saved a draft in each course. Nothing of what is in it. */
    readonly draftTimes: (scope: ReportScope) => Effect.Effect<ByLearnerAndCourse<number>>
    /**
     * Of one course, in the order of their usernames, after `after`. `total` counts all of them, and
     * `left` those among them who have left.
     */
    readonly enrolledIn: (
      courseId: CourseId,
      page: { readonly after: string | null; readonly limit: number },
    ) => Effect.Effect<Listed<EnrolledLearner> & { readonly left: number }>
  }
>()("app/LearnerReports") {}

/** How long a check run may take from its ticket to its results. */
export const ticketLifetimeMs = 24 * 60 * 60 * 1000
export const attemptsKept = 20
export const compileJobsKeptMs = 90 * 24 * 60 * 60 * 1000

/** What a piece of code is, for its colour. */
export const CodeTokenKind = Schema.Literals(["comment", "keyword", "type", "string", "number", "macro", "function"])
export type CodeTokenKind = typeof CodeTokenKind.Type

/** The beginning of a program, to look at and not to work on. */
export const CodePicture = Schema.Struct({
  lines: Schema.Array(Schema.Array(Schema.Struct({ text: Schema.String, kind: Schema.NullOr(CodeTokenKind) }))),
  /** False when the program goes on after these lines, or a line after what is here of it. */
  isWhole: Schema.Boolean,
})
export type CodePicture = typeof CodePicture.Type

export interface CodeToDraw extends CodeFile {
  readonly technology: TechnologyId
}

/** Colours code on the server, so a page that only shows some needs no editor. */
export class CodePictures extends Context.Service<
  CodePictures,
  {
    /** Takes code of any size and gives back a picture of bounded size, however broken the code is. */
    readonly draw: (code: CodeToDraw) => CodePicture
  }
>()("app/CodePictures") {}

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

/**
 * A place for one job on a compile worker, taken. Nobody else gets it until whoever has it gives it back.
 * Giving it back a second time does nothing.
 */
export interface CompileSlot {
  /** Which worker, by its place in the settings, from 1. For the log. */
  readonly worker: number
  /** How many workers took jobs at that moment, this one included. For the log. */
  readonly workersUp: number
  readonly compile: (
    unit: BuildUnit,
  ) => Effect.Effect<CompilerOutput, WorkerLost | CompilerTooSlow | CompilerUnavailable | CompilerBusy>
  readonly release: Effect.Effect<void>
}

/**
 * The compile workers, as slots. How many there are, which of them answer and how a job gets there is the
 * adapter's business; who gets a slot is the queue's (compile-queue.ts).
 */
export class CompileWorkers extends Context.Service<
  CompileWorkers,
  {
    /** Takes a slot if one is free now. */
    readonly take: Effect.Effect<Option.Option<CompileSlot>>
    /** Waits until a slot is free, without taking it. Fails when no worker is there and none comes back soon. */
    readonly free: Effect.Effect<void, CompilerUnavailable>
  }
>()("app/CompileWorkers") {}

/** The worker went away before it had answered. Another one can do the job. */
export class WorkerLost extends Schema.TaggedError<WorkerLost>()("WorkerLost", { detail: Schema.String }) {}

/** A worker had the job for as long as a compile may take. */
export class CompilerTooSlow extends Schema.TaggedError<CompilerTooSlow>()("CompilerTooSlow", {}) {}

/** Nobody had time for the job: the queue is full, its turn did not come, or others use the worker. */
export class CompilerBusy extends Schema.TaggedError<CompilerBusy>()("CompilerBusy", {}) {}

/** No worker is there, or the one that had the job said that it cannot do it. */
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

export const AuditAction = Schema.Literals([
  "sign-in",
  "sign-in-failed",
  "sign-out",
  "password-changed",
  "password-reset",
  "totp-enabled",
  "totp-disabled",
  "identity-linked",
  "identity-unlinked",
  "invite-created",
  "invite-accepted",
  "invite-revoked",
  "reset-created",
  "user-disabled",
  "user-enabled",
  "role-changed",
  "setup-completed",
])
export type AuditAction = typeof AuditAction.Type

/** Words from this list only, so no token, password, code or typed name can end up in the log. */
export interface AuditDetail {
  readonly role?: Role
  readonly method?: SessionMethod
  /** What was wrong with a sign-in. `changed`: the account changed while it was being checked. */
  readonly reason?: "password" | "code" | "changed" | "identity"
  /** `owner`: at the server's command line. */
  readonly by?: "owner"
  readonly sessions?: "others" | "all"
}

/** Null leaves nothing out. */
export interface AuditFilter {
  /** A whole username: whoever did it, or whom it was done to. */
  readonly user: string | null
  readonly action: AuditAction | null
}

/** An entry with the names the accounts have now. */
export interface AuditListed {
  readonly id: number
  readonly at: number
  /** An `AuditAction`, or one that only a newer version knows. */
  readonly action: string
  readonly actor: string | null
  readonly subject: string | null
  readonly network: string
  readonly detail: Readonly<Record<string, string>>
}

export class AuditLog extends Context.Service<
  AuditLog,
  {
    readonly record: (e: {
      readonly action: AuditAction
      readonly actor: UserId | null
      readonly subject: UserId | null
      /** The client's /24 or /64, or "local". */
      readonly network: string
      readonly detail: AuditDetail
    }) => Effect.Effect<void>
    /** Newest first, before the entry with id `before`. */
    readonly page: (
      page: { readonly before: number | null; readonly limit: number } & AuditFilter,
    ) => Effect.Effect<Listed<AuditListed>>
  }
>()("app/AuditLog") {}

/** `burst` actions at once, then one every `refillMs`. */
export interface TokenBucket {
  readonly burst: number
  readonly refillMs: number
}

/**
 * `free` attempts, then a wait after each: `firstMs`, doubling up to `maxMs`. Without an attempt for
 * `forgetMs`, it starts over.
 */
export interface Backoff {
  readonly free: number
  readonly firstMs: number
  readonly maxMs: number
  readonly forgetMs: number
}

export type AttemptTable = "sign-in" | "password-change" | "totp"

/**
 * Bounded in-memory tables, for a single app instance. Each table holds its own keys and drops the
 * one that was used least recently. The caller brings the policy; the adapter only counts.
 */
export class RateLimits extends Context.Service<
  RateLimits,
  {
    /** Fails when the key is over budget, saying how long to wait. */
    readonly take: (
      table: "compile-user" | "feedback-user" | "sign-in-network" | "sign-on-network",
      key: string,
      policy: TokenBucket,
    ) => Effect.Effect<void, RateLimited>
    /**
     * Charges one attempt before anything is checked, so attempts at the same time cannot all see the
     * old count. Fails, without a charge, while the key has to wait.
     */
    readonly attempt: (table: AttemptTable, key: string, policy: Backoff) => Effect.Effect<void, RateLimited>
    /** The attempt was right: only wrong ones count. */
    readonly refund: (table: AttemptTable, key: string) => Effect.Effect<void>
    /** Starts over. */
    readonly clear: (table: AttemptTable, key: string) => Effect.Effect<void>
  }
>()("app/RateLimits") {}

export class RateLimited extends Schema.TaggedError<RateLimited>()("RateLimited", { retryAfterMs: Schema.Number }) {}
