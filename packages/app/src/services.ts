/**
 * Application services: the only API transports call. Every method takes an Authorized<C>
 * (or client info for sign-in) explicitly; there is no ambient "current user".
 * Inputs are already decoded domain types; outputs are wire-safe domain types.
 */

import type {
  ArtifactId,
  CompileRunRequest,
  CompileRunResult,
  EvidenceRejected,
  ExecutionRefused,
  MalformedEvidence,
  PrepareCheckRequest,
  PrepareCheckResult,
  Role,
  UserId,
} from "@workspace/domain"
import {
  CourseId,
  Doc,
  EditorSettings,
  LessonId,
  SourceFiles,
  StepId,
  StepStatus,
  StepViewSchema,
  Tally,
  TechnologyId,
} from "@workspace/domain"
import { Context, type Effect, type Option, type Redacted, Schema } from "effect"
import type { Authorized, Capability } from "./authorized.ts"
import type { RateLimited } from "./ports.ts"

// ---------------------------------------------------------------------------------------------
// Errors visible to transports (all Schema'd so the bridge can encode them)

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { what: Schema.String }) {}
export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}
export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  need: Schema.Literals(["learn", "compile", "account", "admin", "admin-sso"]),
}) {}
/** Deliberately uninformative: wrong user, wrong password, disabled, all the same. */
export class SignInFailed extends Schema.TaggedError<SignInFailed>()("SignInFailed", {}) {}
export class LinkInvalid extends Schema.TaggedError<LinkInvalid>()("LinkInvalid", {}) {}

// ---------------------------------------------------------------------------------------------
// Learning

export const StepSlot = Schema.Struct({
  view: StepViewSchema,
  status: StepStatus,
  /** The learner's saved workspace for exercises, else null. */
  draft: Schema.NullOr(SourceFiles),
})
export type StepSlot = typeof StepSlot.Type

const LessonRef = Schema.Struct({ lessonId: LessonId, title: Schema.String })

export const LessonPage = Schema.Struct({
  course: Schema.Struct({ id: CourseId, title: Schema.String, technology: TechnologyId, version: Schema.String }),
  lesson: Schema.Struct({
    id: LessonId,
    title: Schema.String,
    minutes: Schema.Int,
    objectives: Schema.Array(Schema.String),
  }),
  steps: Schema.Array(StepSlot),
  /** Sent with the page so SSR renders the right editor chrome and the client loads Vim only when on. */
  editor: EditorSettings,
  prev: Schema.NullOr(LessonRef),
  next: Schema.NullOr(LessonRef),
  /**
   * The lesson footer (CC BY 4.0 3(a)): for each adapted upstream page, the creator, its
   * copyright notice, the licence with a link to its full text, a link to the page at the
   * pinned commit, and what changed; plus which steps are original. The footer always adds
   * the no-endorsement statement and the pointer to the licences' disclaimers. Null for a
   * fully original lesson.
   */
  attribution: Schema.NullOr(
    Schema.Struct({
      sourceTitle: Schema.String,
      creator: Schema.String,
      pages: Schema.Array(
        Schema.Struct({
          url: Schema.String,
          copyright: Schema.String,
          license: Schema.String,
          licenseUrl: Schema.String,
          steps: Schema.Array(StepId),
          changes: Schema.String,
        }),
      ),
      originalSteps: Schema.Array(StepId),
    }),
  ),
})
export type LessonPage = typeof LessonPage.Type

export const CourseOverview = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  summary: Doc,
  tally: Tally,
  resume: Schema.NullOr(Schema.Struct({ lessonId: LessonId, stepId: StepId })),
  modules: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      lessons: Schema.Array(Schema.Struct({ id: LessonId, title: Schema.String, minutes: Schema.Int, tally: Tally })),
    }),
  ),
})
export type CourseOverview = typeof CourseOverview.Type

/** `feedback` is the step kind's Feedback in its encoded form; the renderer decodes it with the kind. */
export const RecordResult = Schema.Struct({ status: StepStatus, feedback: Schema.Unknown })
export type RecordResult = typeof RecordResult.Type

export class Learning extends Context.Service<
  Learning,
  {
    readonly courses: (a: Authorized<"learn">) => Effect.Effect<ReadonlyArray<CourseOverview>>
    readonly course: (a: Authorized<"learn">, id: CourseId) => Effect.Effect<CourseOverview, NotFound>
    readonly lesson: (
      a: Authorized<"learn">,
      courseId: CourseId,
      lessonId: LessonId,
    ) => Effect.Effect<LessonPage, NotFound>
    /**
     * The single, kind-agnostic progress endpoint. `evidence` is decoded by the step's kind.
     * Idempotent: replaying the same evidence yields the same state and status.
     */
    readonly record: (
      a: Authorized<"learn">,
      input: { readonly courseId: CourseId; readonly stepId: StepId; readonly evidence: unknown },
    ) => Effect.Effect<RecordResult, NotFound | EvidenceRejected | MalformedEvidence>
    readonly editorSettings: (a: Authorized<"learn">) => Effect.Effect<EditorSettings>
    /** The Vim toggle. Last write wins; one row per learner. */
    readonly saveEditorSettings: (a: Authorized<"learn">, settings: EditorSettings) => Effect.Effect<void>
    /**
     * Debounced autosave from the editor (and immediate on Vim `:w`). Validated against the
     * course Technology's SourcePolicy.
     */
    readonly saveDraft: (
      a: Authorized<"learn">,
      input: { readonly courseId: CourseId; readonly stepId: StepId; readonly files: SourceFiles },
    ) => Effect.Effect<void, NotFound | ExecutionRefused>
  }
>()("app/Learning") {}

// ---------------------------------------------------------------------------------------------
// Execution

/**
 * Compile admission, in order: technology has a compile profile -> SourcePolicy -> per-user
 * token bucket (burst 6, 1 per 5 s) -> per-user single flight -> cache lookup (hit: no queue)
 * -> bounded wait for one of N sandbox slots (Semaphore; waiting beyond QUEUE -> "busy")
 * -> Compiler.compile with a 20 s budget -> ArtifactStore.put -> compile_log audit row.
 * Concurrent identical requests share one compile (in-flight map keyed by cache key).
 */
export class Execution extends Context.Service<
  Execution,
  {
    readonly compileRun: (
      a: Authorized<"compile">,
      req: CompileRunRequest,
    ) => Effect.Effect<CompileRunResult, ExecutionRefused>
    /** Loads the step's checks from Courses (never from the client), assembles, compiles, issues a ticket. */
    readonly prepareCheck: (
      a: Authorized<"compile">,
      req: PrepareCheckRequest,
    ) => Effect.Effect<PrepareCheckResult, ExecutionRefused | NotFound>
    /** Only artifacts this user's own compile requests produced (compile_jobs), else None. */
    readonly artifact: (a: Authorized<"compile">, id: ArtifactId) => Effect.Effect<Option.Option<Uint8Array>>
  }
>()("app/Execution") {}

// ---------------------------------------------------------------------------------------------
// Auth (redrop model, adapted)

export interface ClientInfo {
  /** Resolved via TRUSTED_PROXIES / hop count by the transport; never raw X-Forwarded-For. */
  readonly ip: string
  readonly userAgent: string
}

/** Returned to the transport, which sets the __Host- cookie. The token never reaches logs. */
export interface IssuedSession {
  readonly token: Redacted.Redacted<string>
  readonly expiresAt: number
}

export type OidcIntent =
  | { readonly _tag: "SignIn" }
  | { readonly _tag: "Link" } // requires a principal; with admin-requires-SSO, an SSO session for admins
  | { readonly _tag: "AcceptInvite"; readonly token: Redacted.Redacted<string> }

/**
 * Who is calling. The one service every transport needs, and the one Layer that changes when
 * accounts arrive: phase 4 runs DevLearnerAuthLive, phase 6 swaps in AuthLive. No other
 * service changes, because every service already takes Authorized<C>.
 */
export class Auth extends Context.Service<
  Auth,
  {
    /**
     * The recheck. Evaluated per call AFTER the body is decoded. With accounts: the session
     * token must exist and be unexpired, the account active, and the role must admit C
     * (admin: canAdmin(requireSso)). Read-only and short: it never holds a write transaction.
     * `session` is None when the request carries no session cookie.
     */
    readonly authorize: <C extends Capability>(
      session: Option.Option<Redacted.Redacted<string>>,
      capability: C,
    ) => Effect.Effect<Authorized<C>, Unauthenticated | Forbidden>
    /** For SSR headers on public pages: who is signed in, if anyone. Grants nothing. */
    readonly whoami: (
      session: Option.Option<Redacted.Redacted<string>>,
    ) => Effect.Effect<Option.Option<{ readonly username: string; readonly displayName: string }>>
  }
>()("app/Auth") {}

/** Sign-in, onboarding, account settings and administration. Absent in dev-learner mode. */
export class Accounts extends Context.Service<
  Accounts,
  {
    readonly signInPassword: (
      input: { readonly username: string; readonly password: Redacted.Redacted<string>; readonly totp: string | null },
      client: ClientInfo,
    ) => Effect.Effect<
      { readonly _tag: "SignedIn"; readonly session: IssuedSession } | { readonly _tag: "TotpRequired" },
      SignInFailed | RateLimited
    >
    readonly beginOidc: (
      intent: OidcIntent,
      account: Authorized<"account"> | null,
    ) => Effect.Effect<{ readonly redirect: URL; readonly state: Redacted.Redacted<string> }, Forbidden>
    /** Never links by email. Unknown (issuer, sub) without an invite -> SignInFailed. */
    readonly completeOidc: (
      callback: { readonly code: string; readonly state: string },
      stateCookie: Redacted.Redacted<string>,
      account: Authorized<"account"> | null,
      client: ClientInfo,
    ) => Effect.Effect<
      { readonly _tag: "SignedIn"; readonly session: IssuedSession } | { readonly _tag: "Linked" },
      SignInFailed | LinkInvalid | Forbidden
    >
    readonly acceptInvitePassword: (
      input: {
        readonly token: Redacted.Redacted<string>
        readonly username: string
        readonly displayName: string
        readonly password: Redacted.Redacted<string>
      },
      client: ClientInfo,
    ) => Effect.Effect<IssuedSession, LinkInvalid>
    /** Reset ends ALL sessions, then signs in fresh. */
    readonly resetPassword: (
      input: { readonly token: Redacted.Redacted<string>; readonly password: Redacted.Redacted<string> },
      client: ClientInfo,
    ) => Effect.Effect<IssuedSession, LinkInvalid>
    /** Change ends all OTHER sessions. */
    readonly changePassword: (
      a: Authorized<"account">,
      current: Redacted.Redacted<string>,
      next: Redacted.Redacted<string>,
      currentSession: Redacted.Redacted<string>,
    ) => Effect.Effect<void, SignInFailed>
    readonly beginTotp: (a: Authorized<"account">) => Effect.Effect<{ readonly otpauthUri: Redacted.Redacted<string> }>
    readonly confirmTotp: (a: Authorized<"account">, code: string) => Effect.Effect<void, SignInFailed | RateLimited>
    readonly disableTotp: (a: Authorized<"account">, code: string) => Effect.Effect<void, SignInFailed | RateLimited>
    readonly unlinkIdentity: (
      a: Authorized<"account">,
      provider: string,
      subject: string,
    ) => Effect.Effect<void, Forbidden>
    readonly signOut: (token: Redacted.Redacted<string>) => Effect.Effect<void>
    /**
     * Admin. Return one-time URLs (token in the URL fragment, so it never reaches server logs,
     * proxies or Referer); no email involved.
     */
    readonly createInvite: (a: Authorized<"admin">, role: Role) => Effect.Effect<URL>
    readonly createReset: (a: Authorized<"admin">, userId: UserId) => Effect.Effect<URL, NotFound>
    readonly setDisabled: (a: Authorized<"admin">, userId: UserId, disabled: boolean) => Effect.Effect<void, NotFound>
    /** On first start with zero admins: create a `setup` link and log its URL once. */
    readonly bootstrap: Effect.Effect<void>
  }
>()("app/Accounts") {}
