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
  Username,
} from "@workspace/domain"
import {
  CourseId,
  Digest,
  Doc,
  EditorSettings,
  FilePath,
  LessonId,
  ModuleId,
  SourceFiles,
  StepId,
  StepKindName,
  StepStatus,
  StepViewSchema,
  Tally,
  TechnologyId,
  UserId,
} from "@workspace/domain"
import { Context, type Effect, type Option, type Redacted, Schema } from "effect"
import type { Authorized, Capability } from "./authorized.ts"
import {
  type AuditFilter,
  CodePicture,
  type Identity,
  type LinkInvalid,
  type RateLimited,
  type SignOnUnavailable,
  type UsernameTaken,
} from "./ports.ts"

// ---------------------------------------------------------------------------------------------
// Errors visible to transports (all Schema'd so the bridge can encode them)

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { what: Schema.String }) {}
export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}
export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  need: Schema.Literals(["learn", "compile", "account", "admin", "admin-sso"]),
}) {}
/** Deliberately uninformative: no such name, wrong password, disabled account, wrong or used code. */
export class SignInFailed extends Schema.TaggedError<SignInFailed>()("SignInFailed", {}) {}
/** TOTP is on already, or it is off, or another secret was offered since the page was loaded. */
export class TotpChanged extends Schema.TaggedError<TotpChanged>()("TotpChanged", {}) {}

// ---------------------------------------------------------------------------------------------
// Learning

/** `savedAt` is the server's clock, compared with what the browser's crash buffer was based on. */
export const Draft = Schema.Struct({ files: SourceFiles, savedAt: Schema.Int })
export type Draft = typeof Draft.Type

export const StepSlot = Schema.Struct({
  view: StepViewSchema,
  /** How long the step takes: the author's number, or what its kind usually takes. */
  minutes: Schema.Int,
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
  course: Schema.Struct({
    ...{ id: CourseId, title: Schema.String, technology: TechnologyId, version: Schema.String },
    /** How many it has. */
    lessons: Schema.Int,
    steps: Schema.Int,
  }),
  lesson: Schema.Struct({
    id: LessonId,
    /** Its place in the course, from 1. */
    number: Schema.Int,
    title: Schema.String,
    minutes: Schema.Int,
    objectives: Schema.Array(Schema.String),
  }),
  steps: Schema.Array(StepSlot),
  /** Sent with the page so SSR renders the right editor chrome and the client loads Vim only when on. */
  editor: EditorSettings,
  prev: Schema.NullOr(LessonRef),
  /**
   * Where to go on after this lesson: the next one with something left to do, or else the first one that was
   * skipped. Null when all the others are done.
   */
  next: Schema.NullOr(Schema.Struct({ ...LessonRef.fields, minutes: Schema.Int, wasSkipped: Schema.Boolean })),
  /** Null for a lesson written entirely here. */
  attribution: Schema.NullOr(LessonAttribution),
})
export type LessonPage = typeof LessonPage.Type

/** Where to go on: the first step in course order that is not done. */
export const Resume = Schema.Struct({
  lessonId: LessonId,
  lessonTitle: Schema.String,
  /** Whether each step of the lesson is done, in order. */
  lessonSteps: Schema.Array(Schema.Boolean),
  stepId: StepId,
  stepTitle: Schema.String,
  stepKind: StepKindName,
  /** Its place in the lesson, from 1. */
  stepNumber: Schema.Int,
  /** As in StepSlot. */
  stepMinutes: Schema.Int,
})
export type Resume = typeof Resume.Type

/** Since when the learner has joined a course. Null when they have not, or have left. */
const JoinedAt = Schema.NullOr(Schema.Int)

/** A course the learner has joined. */
export const CourseSummary = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  /** Where somebody who has finished it goes over it again. */
  firstLesson: LessonId,
  joinedAt: Schema.Int,
  tally: Tally,
  /** Null when every step is done. */
  resume: Schema.NullOr(Resume),
})
export type CourseSummary = typeof CourseSummary.Type

/** Enrolment and progress in one course. Null for a visitor who is not signed in: the pages of courses are public. */
const OwnProgress = Schema.NullOr(Schema.Struct({ joinedAt: JoinedAt, tally: Tally, resume: Schema.NullOr(Resume) }))

/** A course among the others: what it teaches, how long it is, and how far the learner is. */
export const CourseListing = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  technology: Schema.Struct({ id: TechnologyId, name: Schema.String }),
  /** The first paragraph of the summary. */
  intro: Doc,
  /** How many it has. */
  lessons: Schema.Int,
  minutes: Schema.Int,
  /** Where somebody who has finished it goes over it again. */
  firstLesson: LessonId,
  progress: OwnProgress,
})
export type CourseListing = typeof CourseListing.Type

/** Where a learner who starts a course begins. */
export const CourseStart = Schema.Struct({
  lessonId: LessonId,
  /** The first step that is not done. Null when all of them are. */
  stepId: Schema.NullOr(StepId),
})
export type CourseStart = typeof CourseStart.Type

export const LessonOverview = Schema.Struct({
  id: LessonId,
  title: Schema.String,
  minutes: Schema.Int,
  objectives: Schema.Array(Schema.String),
  /** The kind of each step, in order. */
  steps: Schema.Array(StepKindName),
  /** How many of them are done. Null for a visitor who is not signed in. */
  done: Schema.NullOr(Schema.Int),
})
export type LessonOverview = typeof LessonOverview.Type

export const ModuleOverview = Schema.Struct({
  id: ModuleId,
  title: Schema.String,
  summary: Schema.String,
  lessons: Schema.Array(LessonOverview),
})
export type ModuleOverview = typeof ModuleOverview.Type

const UpNext = Schema.TaggedUnion({
  Step: {
    lessonId: LessonId,
    stepId: StepId,
    title: Schema.String,
    kind: StepKindName,
    minutes: Schema.Int,
  },
  Lesson: { lessonId: LessonId, title: Schema.String, minutes: Schema.Int },
})
export type UpNext = typeof UpNext.Type

export const StepCode = Schema.Struct({
  path: FilePath,
  /** `learner`: they changed it. `starter`: they have not yet. `example`: from the text of the step. */
  whose: Schema.Literals(["learner", "starter", "example"]),
  /** The earlier step it is from. Null for the code of the step to go on with. */
  from: Schema.NullOr(Schema.String),
  ...CodePicture.fields,
})
export type StepCode = typeof StepCode.Type

export const HomePage = Schema.TaggedUnion({
  /** A learner who is new, or has left every course. */
  NothingJoined: {
    /** The first of the catalog. None on a server without courses. */
    courses: Schema.Array(CourseListing),
    /** How many courses the catalog has. */
    count: Schema.Int,
  },
  Joined: {
    /** All that are joined. The one worked on last comes first, and finished ones after the others. */
    courses: Schema.NonEmptyArray(CourseSummary),
    /** What is in the first course. `code` and `upNext` are about it too. */
    modules: Schema.Array(ModuleOverview),
    code: Schema.NullOr(StepCode),
    /** After the step to go on with. */
    upNext: Schema.Array(UpNext),
    /** Some that are not joined. */
    others: Schema.Array(CourseListing),
    /** How many courses the catalog has. */
    count: Schema.Int,
  },
})
export type HomePage = typeof HomePage.Type

export const CourseOverview = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  version: Schema.String,
  technology: Schema.String,
  summary: Doc,
  attribution: Schema.NullOr(SourceCredit),
  progress: OwnProgress,
  modules: Schema.Array(ModuleOverview),
})
export type CourseOverview = typeof CourseOverview.Type

/** A course by its name, for the links of the header. */
export const CourseName = Schema.Struct({ id: CourseId, title: Schema.String })
export type CourseName = typeof CourseName.Type

/** The names of everything in a course, for finding a place in it. In course order, without progress. */
export const CourseContents = Schema.Struct({
  ...CourseName.fields,
  joined: Schema.Boolean,
  lessons: Schema.Array(
    Schema.Struct({
      id: LessonId,
      title: Schema.String,
      module: Schema.String,
      steps: Schema.Array(Schema.Struct({ id: StepId, title: Schema.String, kind: StepKindName })),
    }),
  ),
})
export type CourseContents = typeof CourseContents.Type

/** `feedback` is the step kind's Feedback in its encoded form; the renderer decodes it with the kind. */
export const RecordResult = Schema.Struct({ status: StepStatus, feedback: Schema.Unknown })
export type RecordResult = typeof RecordResult.Type

export class Learning extends Context.Service<
  Learning,
  {
    /** The courses this learner has joined and what to do next, or courses to begin with. */
    readonly home: (a: Authorized<"learn">) => Effect.Effect<HomePage>
    /**
     * Every course there is. Public; with a learner, their enrolment and progress too, and in the order that
     * serves them: joined and unfinished, the one worked on last first, then not joined, then finished.
     */
    readonly courses: (a: Authorized<"learn"> | null) => Effect.Effect<ReadonlyArray<CourseListing>>
    /** Public. With a learner, their enrolment and progress too. */
    readonly course: (a: Authorized<"learn"> | null, id: CourseId) => Effect.Effect<CourseOverview, NotFound>
    /** Doing it again changes nothing. After leaving, it brings everything back. */
    readonly join: (a: Authorized<"learn">, id: CourseId) => Effect.Effect<CourseStart, NotFound>
    /** Progress and drafts stay. Never refused, so a course that has left the catalog can be left too. */
    readonly leave: (a: Authorized<"learn">, id: CourseId) => Effect.Effect<void>
    /** Public, as the course pages are. */
    readonly names: Effect.Effect<ReadonlyArray<CourseName>>
    /** What the palette finds. The same for every learner, but for which courses they have joined. */
    readonly contents: (a: Authorized<"learn">) => Effect.Effect<ReadonlyArray<CourseContents>>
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
     * Idempotent: replaying the same evidence yields the same state and status. Whoever works in a course
     * has joined it, also after leaving; the same goes for `saveDraft`.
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

/** `needs-sso`: an admin whose session did not begin with single sign-on, where that is required. */
export interface Visitor {
  readonly username: string
  readonly displayName: string
  readonly admin: "yes" | "needs-sso" | "no"
}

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
    readonly whoami: (session: Option.Option<Redacted.Redacted<string>>) => Effect.Effect<Option.Option<Visitor>>
  }
>()("app/Auth") {}

/** What the account page shows. */
export interface AccountOverview {
  readonly username: string
  readonly displayName: string
  readonly totp: boolean
  /** Has one, and may sign in with it. */
  readonly password: boolean
  /** Other browsers that are signed in. */
  readonly otherSessions: number
}

/**
 * Sign-in, one-time links and a learner's own account. Absent in dev-learner mode. Where nobody signs
 * in with a password (PASSWORD_LOGIN=false), everything about passwords is a NotFound.
 */
export class Accounts extends Context.Service<
  Accounts,
  {
    readonly passwordLogin: boolean
    readonly signIn: (
      input: { readonly username: string; readonly password: Redacted.Redacted<string>; readonly totp: string | null },
      client: Client,
    ) => Effect.Effect<SignInResult, SignInFailed | RateLimited | NotFound>
    readonly signOut: (token: Redacted.Redacted<string>, client: Client) => Effect.Effect<void>

    /** Whether a link still works, before somebody fills in a form for it. Does not use it. */
    readonly inspectLink: (
      token: Redacted.Redacted<string>,
      purpose: "invite" | "setup" | "reset",
    ) => Effect.Effect<
      {
        readonly username: string | null
        /** False: the account has to begin with single sign-on. */
        readonly password: boolean
      },
      LinkInvalid
    >
    /**
     * Uses an invite or the setup link. The role comes from the link. An admin's account is not made with
     * a password where admin work needs single sign-on: it could do none of it.
     */
    readonly createAccount: (
      input: {
        readonly token: Redacted.Redacted<string>
        readonly purpose: "invite" | "setup"
        readonly username: Username
        readonly displayName: DisplayName
        readonly password: Redacted.Redacted<string>
      },
      client: Client,
    ) => Effect.Effect<IssuedSession, LinkInvalid | UsernameTaken | RateLimited | Forbidden | NotFound>
    /** Ends ALL sessions, then signs in, or asks for a normal sign-in when the account has TOTP on. */
    readonly resetPassword: (
      input: { readonly token: Redacted.Redacted<string>; readonly password: Redacted.Redacted<string> },
      client: Client,
    ) => Effect.Effect<SignInResult, LinkInvalid | RateLimited | NotFound>

    /** `session` is the one the call came with: it stays. */
    readonly overview: (a: Authorized<"account">, session: Redacted.Redacted<string>) => Effect.Effect<AccountOverview>
    /** Ends all OTHER sessions. */
    readonly changePassword: (
      a: Authorized<"account">,
      input: { readonly current: Redacted.Redacted<string>; readonly next: Redacted.Redacted<string> },
      session: Redacted.Redacted<string>,
      client: Client,
    ) => Effect.Effect<void, SignInFailed | RateLimited | NotFound>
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
// Single sign-on. Absent without an identity provider.

/** What a visitor who leaves for the provider wants when they are back. */
export type SignOnIntent =
  /** `to` is a path of this site, checked by the transport. */
  | { readonly _tag: "SignIn"; readonly to: string }
  /** Needs the account's own session. An admin needs one that began with single sign-on, where that is required. */
  | { readonly _tag: "Link" }
  | {
      readonly _tag: "CreateAccount"
      readonly token: Redacted.Redacted<string>
      readonly purpose: "invite" | "setup"
      readonly username: Username
      readonly displayName: DisplayName
    }

/** Why somebody came back with nothing, in words a page has a sentence for. */
export const SignOnProblem = Schema.Literals([
  /** The provider refused, what it sent did not pass, or nobody here has that identity: all the same. */
  "refused",
  "cancelled",
  "unavailable",
  /** Too old, not from this browser, or another try began after it. */
  "stale",
  "link-invalid",
  "username-taken",
  /** The identity belongs to another account. */
  "identity-taken",
  /** The account has another identity of this provider. */
  "already-linked",
  "signed-out",
  "needs-sso",
])
export type SignOnProblem = typeof SignOnProblem.Type

export class SignOnFailed extends Schema.TaggedError<SignOnFailed>()("SignOnFailed", {
  problem: SignOnProblem,
  /** Where the visitor was: the settings, or a page for somebody who is not signed in. */
  during: Schema.Literals(["link", "sign-in"]),
}) {}

/** Taking this away would leave the account without a way in, or the site without an admin. */
export class StillNeeded extends Schema.TaggedError<StillNeeded>()("StillNeeded", {
  by: Schema.Literals(["account", "site"]),
}) {}

/** An admin gets in with single sign-on only here, and this account has none linked. */
export class NotLinked extends Schema.TaggedError<NotLinked>()("NotLinked", {}) {}

export const LinkedIdentity = Schema.Struct({
  provider: Schema.String,
  subject: Schema.String,
  createdAt: Schema.Int,
  /** Whether it signs in today. False for one of a provider that was configured before. */
  current: Schema.Boolean,
})
export type LinkedIdentity = typeof LinkedIdentity.Type

export class SingleSignOn extends Context.Service<
  SingleSignOn,
  {
    /** What to call the provider on a button. */
    readonly label: string
    /** `ticket` is sealed. It goes into a cookie, and only the browser that has it can finish. */
    readonly begin: (
      intent: SignOnIntent,
      account: Authorized<"account"> | null,
      client: Client,
    ) => Effect.Effect<
      { readonly redirect: URL; readonly ticket: Redacted.Redacted<string> },
      SignOnUnavailable | RateLimited | Forbidden | LinkInvalid | UsernameTaken
    >
    /**
     * `query` is what the provider sent the browser back with. Never links by email: an identity that
     * nobody has, without an invite, is refused.
     */
    readonly complete: (
      query: Redacted.Redacted<string>,
      ticket: Option.Option<Redacted.Redacted<string>>,
      account: Authorized<"account"> | null,
      client: Client,
    ) => Effect.Effect<
      { readonly _tag: "SignedIn"; readonly session: IssuedSession; readonly to: string } | { readonly _tag: "Linked" },
      SignOnFailed
    >
    readonly identities: (a: Authorized<"account">) => Effect.Effect<ReadonlyArray<LinkedIdentity>>
    readonly unlink: (
      a: Authorized<"account">,
      identity: Identity,
      session: Redacted.Redacted<string>,
      client: Client,
    ) => Effect.Effect<void, Forbidden | StillNeeded | NotFound>
  }
>()("app/SingleSignOn") {}

// ---------------------------------------------------------------------------------------------
// Administration

const RoleSchema = Schema.Literals(["admin", "user"])

/** Of the courses of the catalog: how many are joined and not left, and how many of those are finished. */
const CoursesJoined = Schema.Struct({ joined: Schema.Int, finished: Schema.Int })
export type CoursesJoined = typeof CoursesJoined.Type

export const UserSummary = Schema.Struct({
  id: UserId,
  username: Schema.String,
  displayName: Schema.String,
  role: RoleSchema,
  disabled: Schema.Boolean,
  password: Schema.Boolean,
  totp: Schema.Boolean,
  linked: Schema.Boolean,
  createdAt: Schema.Int,
  courses: CoursesJoined,
})
export type UserSummary = typeof UserSummary.Type

export const InviteSummary = Schema.Struct({
  /** Names the invite and does not open it: the hash of its token. */
  id: Digest,
  role: RoleSchema,
  createdBy: Schema.NullOr(Schema.String),
  createdAt: Schema.Int,
  expiresAt: Schema.Int,
})
export type InviteSummary = typeof InviteSummary.Type

export const AuditSummary = Schema.Struct({
  id: Schema.Int,
  at: Schema.Int,
  action: Schema.String,
  actor: Schema.NullOr(Schema.String),
  subject: Schema.NullOr(Schema.String),
  network: Schema.String,
  detail: Schema.Record(Schema.String, Schema.String),
})
export type AuditSummary = typeof AuditSummary.Type

/**
 * One learner in one course, as admins see it: how far, and since when. Nothing that the learner wrote or
 * answered, and nothing about a check run.
 */
const Standing = {
  joinedAt: Schema.Int,
  /** Null: joined now. */
  leftAt: Schema.NullOr(Schema.Int),
  /** As the learner's own pages count it. */
  tally: Tally,
  /** Null: nothing done or saved yet. */
  lastWorkedAt: Schema.NullOr(Schema.Int),
}

export const LearnerCourses = Schema.Struct({
  learner: Schema.Struct({
    id: UserId,
    username: Schema.String,
    displayName: Schema.String,
    disabled: Schema.Boolean,
  }),
  /** The courses of the catalog they have joined. Those they have left come last. */
  courses: Schema.Array(Schema.Struct({ id: CourseId, title: Schema.String, ...Standing })),
})
export type LearnerCourses = typeof LearnerCourses.Type

/** One course of the catalog. The numbers are of the learners who have joined it and not left. */
export const CourseReport = Schema.Struct({
  id: CourseId,
  title: Schema.String,
  version: Schema.String,
  joined: Schema.Int,
  /** Of those, who did or saved something in it in the last 30 days. */
  active: Schema.Int,
  finished: Schema.Int,
})
export type CourseReport = typeof CourseReport.Type

export const CourseLearner = Schema.Struct({
  id: UserId,
  username: Schema.String,
  displayName: Schema.String,
  disabled: Schema.Boolean,
  ...Standing,
})
export type CourseLearner = typeof CourseLearner.Type

/** One page of those who have joined a course. `total` counts all of them, `left` those who have left. */
export const CourseLearners = Schema.Struct({
  course: Schema.Struct({ id: CourseId, title: Schema.String, version: Schema.String }),
  items: Schema.Array(CourseLearner),
  total: Schema.Int,
  left: Schema.Int,
  next: Schema.NullOr(Schema.String),
})
export type CourseLearners = typeof CourseLearners.Type

/** Part of a list that may be long. `next` asks for the part after it; null at the end. */
export interface PageOf<A, C> {
  readonly items: ReadonlyArray<A>
  /** In all parts together. */
  readonly total: number
  readonly next: C | null
}

/**
 * For the admin pages. Links carry their token in the URL fragment; no email is sent. What it says of
 * learning is read only: nothing here changes an enrolment.
 */
export class Administration extends Context.Service<
  Administration,
  {
    readonly users: (
      a: Authorized<"admin">,
      page: { readonly after: string | null; readonly search: string | null },
    ) => Effect.Effect<PageOf<UserSummary, string>>
    readonly learner: (a: Authorized<"admin">, userId: UserId) => Effect.Effect<LearnerCourses, NotFound>
    /** Every course of the catalog, in its order. */
    readonly courses: (a: Authorized<"admin">) => Effect.Effect<ReadonlyArray<CourseReport>>
    readonly courseLearners: (
      a: Authorized<"admin">,
      courseId: CourseId,
      page: { readonly after: string | null },
    ) => Effect.Effect<CourseLearners, NotFound>
    readonly invites: (a: Authorized<"admin">) => Effect.Effect<ReadonlyArray<InviteSummary>>
    readonly auditLog: (
      a: Authorized<"admin">,
      page: { readonly before: number | null } & AuditFilter,
    ) => Effect.Effect<PageOf<AuditSummary, number>>
    readonly createInvite: (
      a: Authorized<"admin">,
      role: Role,
      client: Client,
    ) => Effect.Effect<Redacted.Redacted<URL>, Forbidden>
    readonly revokeInvite: (a: Authorized<"admin">, id: Digest, client: Client) => Effect.Effect<void, NotFound>
    /** Not for a disabled account, nor where nobody signs in with a password. */
    readonly createReset: (
      a: Authorized<"admin">,
      userId: UserId,
      client: Client,
    ) => Effect.Effect<Redacted.Redacted<URL>, NotFound | Forbidden>
    /** For somebody who has lost their authenticator. */
    readonly removeTotp: (a: Authorized<"admin">, userId: UserId, client: Client) => Effect.Effect<void, NotFound>
    /** Never the last admin who can get in. */
    readonly setDisabled: (
      a: Authorized<"admin">,
      userId: UserId,
      disabled: boolean,
      client: Client,
    ) => Effect.Effect<void, NotFound | StillNeeded>
    /** Takes the role from nobody who is the last admin who can get in. */
    readonly setRole: (
      a: Authorized<"admin">,
      userId: UserId,
      role: Role,
      client: Client,
    ) => Effect.Effect<void, NotFound | StillNeeded | NotLinked | Forbidden>
  }
>()("app/Administration") {}
