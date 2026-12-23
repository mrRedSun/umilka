/**
 * Application services: the only API transports call. Every method takes an Authorized<C>
 * (or client info for sign-in) explicitly; there is no ambient "current user".
 * Inputs are already decoded domain types; outputs are wire-safe domain types.
 */

import type {
  ArtifactId,
  CompileRunRequest,
  CompileRunResult,
  DisplayName,
  EvidenceRejected,
  ExecutionRefused,
  MalformedEvidence,
  PrepareCheckRequest,
  PrepareCheckResult,
  Role,
  UserId,
  Username,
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
import type { LinkInvalid, RateLimited, SsoUnavailable, UsernameTaken } from "./ports.ts"

// ---------------------------------------------------------------------------------------------
// Errors visible to transports (all Schema'd so the bridge can encode them)

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { what: Schema.String }) {}
export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}
export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  need: Schema.Literals(["learn", "compile", "account", "admin", "admin-sso"]),
}) {}
/** Deliberately uninformative: no such name, wrong password, disabled account, wrong or used code. */
export class SignInFailed extends Schema.TaggedError<SignInFailed>()("SignInFailed", {}) {}
/** An admin's own account is looked after on the settings page, not the admin page. */
export class OwnAccount extends Schema.TaggedError<OwnAccount>()("OwnAccount", {}) {}
/** TOTP is on already, or it is off, or another secret was offered since the page was loaded. */
export class TotpChanged extends Schema.TaggedError<TotpChanged>()("TotpChanged", {}) {}

// ---------------------------------------------------------------------------------------------
// Learning

/** `savedAt` is the server's clock, compared with what the browser's crash buffer was based on. */
export const Draft = Schema.Struct({ files: SourceFiles, savedAt: Schema.Int })
export type Draft = typeof Draft.Type

export const StepSlot = Schema.Struct({
  view: StepViewSchema,
  status: StepStatus,
  /**
   * Feedback the learner has already been given, encoded by the step's kind: hints they revealed,
   * questions they answered. Nothing else about hints, solutions or answers is in the page.
   */
  recall: Schema.Array(Schema.Unknown),
  /** The learner's saved files for an exercise, else null. */
  draft: Schema.NullOr(Draft),
})
export type StepSlot = typeof StepSlot.Type

const LessonRef = Schema.Struct({ lessonId: LessonId, title: Schema.String })

const LicenceRef = Schema.Struct({
  name: Schema.String,
  /** Where this site serves the full text. */
  url: Schema.String,
})

/** What both licences ask for about the work a course adapts (CC BY 4.0 3(a), Apache-2.0 4). */
export const SourceCredit = Schema.Struct({
  title: Schema.String,
  url: Schema.String,
  commit: Schema.String,
  creator: Schema.String,
  prose: LicenceRef,
  code: LicenceRef,
  changes: Schema.String,
})
export type SourceCredit = typeof SourceCredit.Type

/**
 * The lesson footer: for each adapted upstream page its copyright notice, licence, link at the
 * pinned commit and what changed; plus which steps are original. The footer always adds the
 * no-endorsement statement and the pointer to the licences' disclaimers.
 */
export const LessonAttribution = Schema.Struct({
  source: SourceCredit,
  pages: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      url: Schema.String,
      copyright: Schema.String,
      licence: LicenceRef,
      /** Titles of the steps adapted from this page. */
      steps: Schema.Array(Schema.String),
      changes: Schema.String,
    }),
  ),
  /** Titles of the steps adapted from nothing. */
  originalSteps: Schema.Array(Schema.String),
})
export type LessonAttribution = typeof LessonAttribution.Type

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
  /** Null for a lesson written entirely here. */
  attribution: Schema.NullOr(LessonAttribution),
})
export type LessonPage = typeof LessonPage.Type

/** Where to go on: the first step in course order that is not done. */
const Resume = Schema.Struct({
  lessonId: LessonId,
  lessonTitle: Schema.String,
  stepId: StepId,
  stepTitle: Schema.String,
})

export const CourseSummary = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  tally: Tally,
  /** Null when every step is done. */
  resume: Schema.NullOr(Resume),
})
export type CourseSummary = typeof CourseSummary.Type

export const CourseOverview = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  version: Schema.String,
  technology: Schema.String,
  summary: Doc,
  attribution: Schema.NullOr(SourceCredit),
  /** Null for a visitor who is not signed in: the page is public, progress is not. */
  progress: Schema.NullOr(Schema.Struct({ tally: Tally, resume: Schema.NullOr(Resume) })),
  modules: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      summary: Schema.String,
      lessons: Schema.Array(
        Schema.Struct({
          id: LessonId,
          title: Schema.String,
          minutes: Schema.Int,
          steps: Schema.Int,
          exercises: Schema.Int,
          /** Null when `progress` is. */
          done: Schema.NullOr(Schema.Int),
        }),
      ),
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
    readonly courses: (a: Authorized<"learn">) => Effect.Effect<ReadonlyArray<CourseSummary>>
    /** Public. With a learner, their progress too. */
    readonly course: (a: Authorized<"learn"> | null, id: CourseId) => Effect.Effect<CourseOverview, NotFound>
    /** Public: the works the courses adapt, for the credits page. */
    readonly credits: Effect.Effect<ReadonlyArray<SourceCredit>>
    /** A sanitized SVG by the name a `Diagram` block carries. */
    readonly diagram: (a: Authorized<"learn">, asset: string) => Effect.Effect<Option.Option<string>>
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
     * Debounced autosave from the editor (and immediate on Vim `:w`). Exercises only. Validated
     * against the course Technology's SourcePolicy; readonly files are not stored.
     */
    readonly saveDraft: (
      a: Authorized<"learn">,
      input: { readonly courseId: CourseId; readonly stepId: StepId; readonly files: SourceFiles },
    ) => Effect.Effect<Draft, NotFound | ExecutionRefused>
  }
>()("app/Learning") {}

// ---------------------------------------------------------------------------------------------
// Execution

/** Compile admission and check preparation. The order of admission is in execution.ts. */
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

export interface Client {
  /** Resolved from the socket and the trusted proxies by the transport; never a raw X-Forwarded-For. */
  readonly address: string
  /** The session this browser had. Signing in replaces it. */
  readonly session: Option.Option<Redacted.Redacted<string>>
}

/** Returned to the transport, which sets the __Host- cookie. The token never reaches logs. */
export interface IssuedSession {
  readonly token: Redacted.Redacted<string>
  readonly expiresAt: number
}

export type SignInResult =
  | { readonly _tag: "SignedIn"; readonly session: IssuedSession }
  /** The password is right and the account wants a code too. Nothing was opened. */
  | { readonly _tag: "TotpRequired" }

/**
 * Who is calling. The one service every transport needs: AuthLive with accounts, DevLearnerAuthLive
 * without. No other service knows which.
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
    /** For the header of every page: who is signed in, if anyone. Grants nothing. */
    readonly whoami: (
      session: Option.Option<Redacted.Redacted<string>>,
    ) => Effect.Effect<Option.Option<{ readonly username: string; readonly displayName: string }>>
  }
>()("app/Auth") {}

/** What the account page shows. */
export interface AccountOverview {
  readonly username: string
  readonly displayName: string
  readonly totp: boolean
  /** Other browsers that are signed in. */
  readonly otherSessions: number
  /** The role, so the page can lead to the admin page. Whether this session may use it is the admin page's to say. */
  readonly admin: boolean
  /** False for an account that signs in with single sign-on alone. */
  readonly password: boolean
}

/** Sign-in, one-time links and a learner's own account. Absent in dev-learner mode. */
export class Accounts extends Context.Service<
  Accounts,
  {
    readonly signIn: (
      input: { readonly username: string; readonly password: Redacted.Redacted<string>; readonly totp: string | null },
      client: Client,
    ) => Effect.Effect<SignInResult, SignInFailed | RateLimited>
    readonly signOut: (token: Redacted.Redacted<string>, client: Client) => Effect.Effect<void>

    /** Whether a link still works, before somebody fills in a form for it. Does not use it. */
    readonly inspectLink: (
      token: Redacted.Redacted<string>,
      purpose: "invite" | "setup" | "reset",
    ) => Effect.Effect<{ readonly username: string | null }, LinkInvalid>
    /** Uses an invite or the setup link. The role comes from the link. */
    readonly createAccount: (
      input: {
        readonly token: Redacted.Redacted<string>
        readonly purpose: "invite" | "setup"
        readonly username: Username
        readonly displayName: DisplayName
        readonly password: Redacted.Redacted<string>
      },
      client: Client,
    ) => Effect.Effect<IssuedSession, LinkInvalid | UsernameTaken | RateLimited>
    /** Ends ALL sessions, then signs in, or asks for a normal sign-in when the account has TOTP on. */
    readonly resetPassword: (
      input: { readonly token: Redacted.Redacted<string>; readonly password: Redacted.Redacted<string> },
      client: Client,
    ) => Effect.Effect<SignInResult, LinkInvalid | RateLimited>

    /** `session` is the one the call came with: it stays. */
    readonly overview: (a: Authorized<"account">, session: Redacted.Redacted<string>) => Effect.Effect<AccountOverview>
    /** Ends all OTHER sessions. */
    readonly changePassword: (
      a: Authorized<"account">,
      input: { readonly current: Redacted.Redacted<string>; readonly next: Redacted.Redacted<string> },
      session: Redacted.Redacted<string>,
      client: Client,
    ) => Effect.Effect<void, SignInFailed | RateLimited>
    readonly signOutOthers: (
      a: Authorized<"account">,
      session: Redacted.Redacted<string>,
      client: Client,
    ) => Effect.Effect<void>
    /** Offers a new secret. It does nothing until a code from it is confirmed. */
    readonly beginTotp: (
      a: Authorized<"account">,
    ) => Effect.Effect<{ readonly otpauthUri: Redacted.Redacted<string> }, TotpChanged>
    readonly confirmTotp: (
      a: Authorized<"account">,
      code: string,
      client: Client,
    ) => Effect.Effect<void, SignInFailed | RateLimited | TotpChanged>
    readonly disableTotp: (
      a: Authorized<"account">,
      code: string,
      client: Client,
    ) => Effect.Effect<void, SignInFailed | RateLimited | TotpChanged>

    /**
     * At every start. While there is no admin: makes a setup link, which ends the one before it, and
     * returns it to be logged once.
     */
    readonly bootstrap: Effect.Effect<Option.Option<Redacted.Redacted<URL>>>
  }
>()("app/Accounts") {}

/**
 * What whoever runs the server may do from its command line, with no session. Only the `accounts`
 * command provides it; the web app does not, so no request can reach it.
 */
export class AccountsOwner extends Context.Service<
  AccountsOwner,
  {
    readonly invite: (role: Role) => Effect.Effect<Redacted.Redacted<URL>>
    readonly reset: (username: string) => Effect.Effect<Redacted.Redacted<URL>, NotFound>
    /** For somebody who has lost their authenticator. */
    readonly removeTotp: (username: string) => Effect.Effect<void, NotFound>
    readonly setDisabled: (username: string, disabled: boolean) => Effect.Effect<void, NotFound>
  }
>()("app/AccountsOwner") {}

// ---------------------------------------------------------------------------------------------
// Single sign-on (OpenID Connect, authorization code with PKCE)

/** What a visit to the provider is for. It travels to the provider and back in the sealed state cookie. */
export type SsoIntent =
  /** `to`: the page of this site to go on to afterwards. */
  | { readonly _tag: "SignIn"; readonly to: string | null }
  /** Adds an identity to the account that is signed in. */
  | { readonly _tag: "Link" }
  /** Makes an account from an invite or the setup link, with an identity instead of a password. */
  | {
      readonly _tag: "Join"
      readonly purpose: "invite" | "setup"
      readonly token: Redacted.Redacted<string>
      readonly username: Username
      readonly displayName: DisplayName
    }

/** The browser goes to `redirect` with `cookie` set, for 10 minutes at most. */
export interface SsoStart {
  readonly redirect: URL
  readonly cookie: Redacted.Redacted<string>
  readonly expiresAt: number
}

/** Why the visit to the provider came to nothing, in as few words as a page needs. */
export type SsoProblem =
  /** Refused, cancelled, too old, or an identity no account has: all the same to the visitor. */
  | "failed"
  | "unavailable"
  | "rate-limited"
  | "username-taken"
  /** Linking or joining with an identity that another account has. */
  | "identity-taken"
  | "link-invalid"
  /** With ADMIN_REQUIRE_SSO, an admin links only from a session that began with single sign-on. */
  | "forbidden"

export type SsoOutcome =
  | { readonly _tag: "SignedIn"; readonly session: IssuedSession; readonly to: string | null }
  | { readonly _tag: "Linked" }
  | { readonly _tag: "Failed"; readonly intent: SsoIntent["_tag"] | null; readonly problem: SsoProblem }
  /** A link's own page can say what went wrong, with the token it was opened with. */
  | {
      readonly _tag: "JoinFailed"
      readonly purpose: "invite" | "setup"
      readonly token: Redacted.Redacted<string>
      readonly problem: SsoProblem
    }

/** The account would have no way in without this identity: no password and no other identity. */
export class LastWayIn extends Schema.TaggedError<LastWayIn>()("LastWayIn", {}) {}

export class SingleSignOn extends Context.Service<
  SingleSignOn,
  {
    /** What the button says: "Sign in with <label>". */
    readonly label: string
    /**
     * Where to send the browser, and the state it keeps meanwhile. Link needs the account that is
     * signed in; with ADMIN_REQUIRE_SSO, an admin's session must have begun with single sign-on.
     * Join checks the link and the name first, so nobody goes to the provider for nothing.
     */
    readonly begin: (
      intent: SsoIntent,
      account: Authorized<"account"> | null,
    ) => Effect.Effect<SsoStart, Forbidden | Unauthenticated | LinkInvalid | UsernameTaken | SsoUnavailable>
    /**
     * The provider sent the browser back. Never links by email: an identity is its issuer and subject,
     * and one that no account has signs nobody in. `account` is the session the browser has, for Link.
     */
    readonly complete: (
      callback: {
        readonly code: string | null
        readonly state: string | null
        /** The provider's own `error`, such as access_denied. */
        readonly error: string | null
      },
      stateCookie: Option.Option<Redacted.Redacted<string>>,
      account: Authorized<"account"> | null,
      client: Client,
    ) => Effect.Effect<SsoOutcome>
    readonly identities: (
      a: Authorized<"account">,
    ) => Effect.Effect<ReadonlyArray<{ readonly issuer: string; readonly subject: string; readonly linkedAt: number }>>
    /** With ADMIN_REQUIRE_SSO, an admin unlinks only from a session that began with single sign-on. */
    readonly unlink: (
      a: Authorized<"account">,
      identity: { readonly issuer: string; readonly subject: string },
      client: Client,
    ) => Effect.Effect<void, Forbidden | LastWayIn | NotFound>
  }
>()("app/SingleSignOn") {}

/** One line of the admin page. `you` is the admin who is looking. */
export interface AccountEntry {
  readonly id: UserId
  readonly username: string
  readonly displayName: string
  readonly role: Role
  readonly disabled: boolean
  readonly totp: boolean
  readonly createdAt: number
  readonly you: boolean
}

/**
 * The admin pages: what the server's owner can do from the command line (AccountsOwner), for an
 * admin in the browser, and written down with who did it. Links carry their token in the URL
 * fragment; no email is sent. An admin's own account is not theirs to reset or disable here.
 */
export class Administration extends Context.Service<
  Administration,
  {
    readonly accounts: (a: Authorized<"admin">) => Effect.Effect<ReadonlyArray<AccountEntry>>
    readonly createInvite: (a: Authorized<"admin">, role: Role, client: Client) => Effect.Effect<Redacted.Redacted<URL>>
    /** Ends the account's earlier reset link. Its sessions stay until the link is used. */
    readonly createReset: (
      a: Authorized<"admin">,
      userId: UserId,
      client: Client,
    ) => Effect.Effect<Redacted.Redacted<URL>, NotFound | OwnAccount>
    /** Disabling ends every session of the account at once. */
    readonly setDisabled: (
      a: Authorized<"admin">,
      userId: UserId,
      disabled: boolean,
      client: Client,
    ) => Effect.Effect<void, NotFound | OwnAccount>
  }
>()("app/Administration") {}
