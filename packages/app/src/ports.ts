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
// Accounts (users, sessions, one-time links). One port, because the rules span tables: a password
// change and the end of the other sessions are one transaction, inside the adapter. Every method
// that acts on something read earlier says what it saw, and does nothing when that has changed.
// Linked identities are part of it: an identity of an issuer opens sessions of one account.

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

/** One line of the admin page. */
export interface AccountEntryRow extends Pick<UserRow, "id" | "username" | "displayName" | "role" | "disabled"> {
  readonly totp: boolean
  readonly createdAt: number
}

export interface NewSession {
  readonly tokenHash: Digest
  readonly method: SessionMethod
  readonly expiresAt: number
  /** The session this browser had before. It ends. */
  readonly replaces: Digest | null
}

/** Who an identity provider says somebody is. Keyed by both: a subject means nothing without its issuer. */
export interface Identity {
  readonly issuer: string
  readonly subject: string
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
    /** Whose session it was. */
    readonly endSession: (tokenHash: Digest) => Effect.Effect<Option.Option<UserId>>
    readonly endOtherSessions: (userId: UserId, keep: Digest) => Effect.Effect<void>
    readonly otherSessions: (userId: UserId, keep: Digest) => Effect.Effect<number>

    /** A new setup link ends the ones before it, and so does a new reset link of the same account. */
    readonly createLink: (link: NewLink) => Effect.Effect<void>
    /** Whether the link can still be used, and for which account. Does not use it. */
    readonly findLink: (
      tokenHash: Digest,
      purpose: LinkPurpose,
    ) => Effect.Effect<Option.Option<{ readonly username: string | null }>>
    /**
     * Uses an invite or setup link (one UPDATE ... RETURNING), makes the account with the link's role
     * and opens its session, all or nothing: a taken name leaves the link as it was. A setup link
     * works only while there is no admin.
     */
    readonly createAccount: (
      link: { readonly tokenHash: Digest; readonly purpose: "invite" | "setup" },
      account: Pick<UserRow, "username" | "displayName"> & { readonly passwordHash: string },
      session: NewSession,
    ) => Effect.Effect<UserId, LinkInvalid | UsernameTaken>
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

    /** Disabling ends every session of the account. */
    readonly setDisabled: (userId: UserId, disabled: boolean) => Effect.Effect<void>
    /** Disabled ones count, so disabling the last admin does not open the setup. */
    readonly hasAdmin: Effect.Effect<boolean>
    /** Every account, the oldest first. */
    readonly listAccounts: Effect.Effect<ReadonlyArray<AccountEntryRow>>

    /** The identities linked to an account, the oldest first. */
    readonly identities: (userId: UserId) => Effect.Effect<ReadonlyArray<Identity & { readonly linkedAt: number }>>
    /**
     * Opens a session of the account this identity is linked to, unless it is disabled. Whose it was, or
     * None and no session.
     */
    readonly openSsoSession: (session: NewSession, identity: Identity) => Effect.Effect<Option.Option<UserId>>
    /** `taken`: another account has it. `already`: this one does. Nothing changes then. */
    readonly linkIdentity: (userId: UserId, identity: Identity) => Effect.Effect<"linked" | "already" | "taken">
    /** `last`: without it the account would have no way in, so it stays. */
    readonly unlinkIdentity: (userId: UserId, identity: Identity) => Effect.Effect<"unlinked" | "last" | "none">
    /**
     * Like `createAccount`, for somebody who signs in with an identity and has no password: uses the
     * link, makes the account, links the identity and opens the session, all or nothing.
     */
    readonly createSsoAccount: (
      link: { readonly tokenHash: Digest; readonly purpose: "invite" | "setup" },
      account: Pick<UserRow, "username" | "displayName">,
      identity: Identity,
      session: NewSession,
    ) => Effect.Effect<UserId, LinkInvalid | UsernameTaken | IdentityTaken>
  }
>()("app/AccountStore") {}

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
/** Never made, used, expired or for something else: all the same. */
export class LinkInvalid extends Schema.TaggedError<LinkInvalid>()("LinkInvalid", {}) {}
/** The identity is another account's already. */
export class IdentityTaken extends Schema.TaggedError<IdentityTaken>()("IdentityTaken", {}) {}

// ---------------------------------------------------------------------------------------------
// Single sign-on

/** What a verified ID token says, once its signature, issuer, audience and times were checked. */
export interface IdTokenClaims extends Identity {
  readonly nonce: string
}

/**
 * The OpenID provider, by authorization code with PKCE. The adapter discovers its endpoints, redeems
 * the code at the token endpoint with the client secret, and verifies the ID token against the
 * provider's keys. Nothing here trusts anything the browser brought but the code.
 */
export class IdentityProvider extends Context.Service<
  IdentityProvider,
  {
    /** The issuer as configured: the `iss` every ID token must carry. */
    readonly issuer: string
    readonly authorizationUrl: (request: {
      readonly state: string
      readonly nonce: string
      readonly codeChallenge: string
      readonly redirectUri: string
    }) => Effect.Effect<URL, SsoUnavailable>
    readonly redeem: (request: {
      readonly code: string
      readonly codeVerifier: Redacted.Redacted<string>
      readonly redirectUri: string
    }) => Effect.Effect<IdTokenClaims, SsoUnavailable | SsoRefused>
  }
>()("app/IdentityProvider") {}

/** The provider cannot be reached, or answers in a way we cannot use. Try again later. */
export class SsoUnavailable extends Schema.TaggedError<SsoUnavailable>()("SsoUnavailable", {}) {}
/** The provider would not redeem the code, or its ID token does not verify. */
export class SsoRefused extends Schema.TaggedError<SsoRefused>()("SsoRefused", { reason: Schema.String }) {}

/** Short-lived state the browser keeps for us, sealed under SECRET_KEY and bound to what it is for. */
export class Sealer extends Context.Service<
  Sealer,
  {
    readonly seal: (purpose: string, plain: Uint8Array) => Effect.Effect<Uint8Array>
    /** None when it was not sealed by us for this purpose, or was changed. */
    readonly open: (purpose: string, sealed: Uint8Array) => Effect.Effect<Option.Option<Uint8Array>>
  }
>()("app/Sealer") {}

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
  | "user-enabled"
  | "setup-completed"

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
      table: "compile-user" | "sign-in-network",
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
