/**
 * Server-function contracts: capability plus input, success and error schemas. Imported by
 * both sides (functions.ts on the server, components through `call`). Pure: schemas only.
 * No contract names a step kind, so a new kind needs no new contract.
 */

import {
  AuditAction,
  AuditSummary,
  type Capability,
  CourseContents,
  CourseLearners,
  CourseListing,
  CourseName,
  CourseOverview,
  CourseReport,
  CourseStart,
  Draft,
  Forbidden,
  HomePage,
  InviteSummary,
  LearnerCourses,
  LessonPage,
  LinkedIdentity,
  LinkInvalid,
  NotFound,
  NotLinked,
  RateLimited,
  RecordResult,
  SignInFailed,
  SignOnUnavailable,
  SourceCredit,
  StillNeeded,
  TotpChanged,
  UsernameTaken,
  UserSummary,
} from "@workspace/app"
import {
  CompileRunRequest,
  CompileRunResult,
  CourseId,
  Digest,
  DisplayName,
  EditorSettings,
  EvidenceRejected,
  ExecutionRefused,
  LessonId,
  MalformedEvidence,
  NewPassword,
  PrepareCheckRequest,
  PrepareCheckResult,
  passwordLength,
  SourceFiles,
  StepId,
  UserId,
  Username,
} from "@workspace/domain"
import { Schema } from "effect"

/** "public" says on purpose that no session is needed. Leaving the capability out does not compile. */
export type ContractCapability = Capability | "public"

export interface Contract<C extends ContractCapability, I, II, A, AE, E, EE> {
  /** For the logs. */
  readonly name: string
  readonly capability: C
  readonly input: Schema.Codec<I, II>
  readonly success: Schema.Codec<A, AE>
  readonly errors: Schema.Codec<E, EE>
}

export const contract = <const C extends ContractCapability, I, II, A, AE, E, EE>(
  c: Contract<C, I, II, A, AE, E, EE>,
): Contract<C, I, II, A, AE, E, EE> => c

export const GetHome = contract({
  name: "GetHome",
  capability: "learn",
  input: Schema.Struct({}),
  success: HomePage,
  errors: Forbidden,
})

export const GetContents = contract({
  name: "GetContents",
  capability: "learn",
  input: Schema.Struct({}),
  success: Schema.Array(CourseContents),
  errors: Forbidden,
})

/** The page of all courses. Holds enrolment and progress only for a learner. */
export const GetCourses = contract({
  name: "GetCourses",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Array(CourseListing),
  errors: Schema.Never,
})

/** The course page. Holds enrolment and progress only for a learner. */
export const GetCourse = contract({
  name: "GetCourse",
  capability: "public",
  input: Schema.Struct({ courseId: CourseId }),
  success: CourseOverview,
  errors: NotFound,
})

export const JoinCourse = contract({
  name: "JoinCourse",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId }),
  success: CourseStart,
  errors: Schema.Union([NotFound, Forbidden]),
})

export const LeaveCourse = contract({
  name: "LeaveCourse",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId }),
  success: Schema.Null,
  errors: Forbidden,
})

/** Somebody else's work that we distribute. `url` is where its licence text is. */
const PartCredit = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  licence: Schema.String,
  url: Schema.String,
  /** The part it is built into. */
  within: Schema.optionalKey(Schema.String),
  /** It ends up in the programs that learners compile. */
  inPrograms: Schema.optionalKey(Schema.Boolean),
})
export type PartCredit = typeof PartCredit.Type

export const GetCredits = contract({
  name: "GetCredits",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Struct({
    sources: Schema.Array(SourceCredit),
    /** The npm packages in what the browser downloads, from the build's licence file. */
    packages: Schema.Array(PartCredit),
    /** Everything in the two images of this release. Null when the app does not run from an image. */
    images: Schema.NullOr(Schema.Struct({ app: Schema.Array(PartCredit), compiler: Schema.Array(PartCredit) })),
  }),
  errors: Schema.Never,
})

export const GetLesson = contract({
  name: "GetLesson",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, lessonId: LessonId }),
  success: LessonPage,
  errors: Schema.Union([NotFound, Forbidden]),
})

/** `evidence` stays unknown here on purpose: the step's kind decodes it (registry behaviorOf). */
export const RecordEvidence = contract({
  name: "RecordEvidence",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, evidence: Schema.Unknown }),
  success: RecordResult,
  errors: Schema.Union([NotFound, Forbidden, EvidenceRejected, MalformedEvidence]),
})

export const SaveDraft = contract({
  name: "SaveDraft",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, files: SourceFiles }),
  success: Draft,
  errors: Schema.Union([NotFound, Forbidden, ExecutionRefused]),
})

export const GetEditorSettings = contract({
  name: "GetEditorSettings",
  capability: "learn",
  input: Schema.Struct({}),
  success: EditorSettings,
  errors: Forbidden,
})

export const SaveEditorSettings = contract({
  name: "SaveEditorSettings",
  capability: "learn",
  input: EditorSettings,
  success: Schema.Null,
  errors: Forbidden,
})

export const CompileRun = contract({
  name: "CompileRun",
  capability: "compile",
  input: CompileRunRequest,
  success: CompileRunResult,
  errors: Schema.Union([Forbidden, ExecutionRefused]),
})

export const PrepareCheck = contract({
  name: "PrepareCheck",
  capability: "compile",
  input: PrepareCheckRequest,
  success: PrepareCheckResult,
  errors: Schema.Union([Forbidden, ExecutionRefused, NotFound]),
})

// ---------------------------------------------------------------------------------------------
// Accounts. Secrets are Redacted from here on, and long input is refused before anything reads it.

const Public = Schema.Struct({
  username: Schema.String,
  displayName: Schema.String,
  admin: Schema.Literals(["yes", "needs-sso", "no"]),
})

/** For the header of every page. */
export const GetVisitor = contract({
  name: "GetVisitor",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Struct({
    learner: Schema.NullOr(Public),
    /** The learner's courses. Empty for a visitor who is not signed in. */
    courses: Schema.Array(CourseName),
    /** False with the development learner: then no account page exists. */
    accounts: Schema.Boolean,
    passwords: Schema.Boolean,
    /** What to call the identity provider. Null without one. */
    signOn: Schema.NullOr(Schema.String),
    /** Read from the headers of the request, so the first HTML already names the right keys. */
    keyboard: Schema.Literals(["mac", "pc"]),
    /** Of umilka, for the footer. "development" when no release runs. */
    version: Schema.String,
  }),
  errors: Schema.Never,
})

const Secret = (longest: number) =>
  Schema.RedactedFromValue(Schema.String.pipe(Schema.check(Schema.isMaxLength(longest))))
const LinkToken = Secret(64)
/** One somebody chose earlier: whether it is right is the server's to say, not the form's. */
const GivenPassword = Secret(passwordLength.max)
const ChosenPassword = Schema.RedactedFromValue(NewPassword)
const Code = Schema.String.pipe(Schema.check(Schema.isMaxLength(16)))

/** The session itself travels in a cookie that no script can read. */
const SignInAnswer = Schema.Literals(["signed-in", "code-needed"])

export const SignIn = contract({
  name: "SignIn",
  capability: "public",
  input: Schema.Struct({
    username: Schema.String.pipe(Schema.check(Schema.isMaxLength(256))),
    password: GivenPassword,
    totp: Schema.NullOr(Code),
  }),
  success: SignInAnswer,
  errors: Schema.Union([SignInFailed, RateLimited, NotFound]),
})

export const SignOut = contract({
  name: "SignOut",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Null,
  errors: NotFound,
})

export const InspectLink = contract({
  name: "InspectLink",
  capability: "public",
  input: Schema.Struct({ token: LinkToken, purpose: Schema.Literals(["invite", "setup", "reset"]) }),
  success: Schema.Struct({ username: Schema.NullOr(Schema.String), password: Schema.Boolean }),
  errors: Schema.Union([LinkInvalid, NotFound]),
})

export const CreateAccount = contract({
  name: "CreateAccount",
  capability: "public",
  input: Schema.Struct({
    token: LinkToken,
    purpose: Schema.Literals(["invite", "setup"]),
    username: Username,
    displayName: DisplayName,
    password: ChosenPassword,
  }),
  success: Schema.Null,
  errors: Schema.Union([LinkInvalid, UsernameTaken, RateLimited, Forbidden, NotFound]),
})

export const ResetPassword = contract({
  name: "ResetPassword",
  capability: "public",
  input: Schema.Struct({ token: LinkToken, password: ChosenPassword }),
  success: SignInAnswer,
  errors: Schema.Union([LinkInvalid, RateLimited, NotFound]),
})

export const GetAccount = contract({
  name: "GetAccount",
  capability: "account",
  input: Schema.Struct({}),
  success: Schema.Struct({
    username: Schema.String,
    displayName: Schema.String,
    totp: Schema.Boolean,
    password: Schema.Boolean,
    otherSessions: Schema.Int,
    identities: Schema.Array(LinkedIdentity),
  }),
  errors: Schema.Union([Forbidden, NotFound]),
})

export const ChangePassword = contract({
  name: "ChangePassword",
  capability: "account",
  input: Schema.Struct({ current: GivenPassword, next: ChosenPassword }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, SignInFailed, RateLimited, NotFound]),
})

export const SignOutOthers = contract({
  name: "SignOutOthers",
  capability: "account",
  input: Schema.Struct({}),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, NotFound]),
})

export const BeginTotp = contract({
  name: "BeginTotp",
  capability: "account",
  input: Schema.Struct({}),
  success: Schema.Struct({ otpauthUri: Schema.RedactedFromValue(Schema.String) }),
  errors: Schema.Union([Forbidden, TotpChanged, NotFound]),
})

export const ConfirmTotp = contract({
  name: "ConfirmTotp",
  capability: "account",
  input: Schema.Struct({ code: Code }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, SignInFailed, RateLimited, TotpChanged, NotFound]),
})

export const DisableTotp = contract({
  name: "DisableTotp",
  capability: "account",
  input: Schema.Struct({ code: Code }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, SignInFailed, RateLimited, TotpChanged, NotFound]),
})

// ---------------------------------------------------------------------------------------------
// Single sign-on. Each answer is the address to go to; the browser gets the sealed ticket as a cookie.

const Leave = Schema.Struct({ redirect: Schema.String })

export const BeginSignOn = contract({
  name: "BeginSignOn",
  capability: "public",
  input: Schema.Struct({ to: Schema.String.pipe(Schema.check(Schema.isMaxLength(1_000))) }),
  success: Leave,
  errors: Schema.Union([SignOnUnavailable, RateLimited, NotFound]),
})

export const BeginAccount = contract({
  name: "BeginAccount",
  capability: "public",
  input: Schema.Struct({
    token: LinkToken,
    purpose: Schema.Literals(["invite", "setup"]),
    username: Username,
    displayName: DisplayName,
  }),
  success: Leave,
  errors: Schema.Union([SignOnUnavailable, RateLimited, LinkInvalid, UsernameTaken, NotFound]),
})

export const BeginLink = contract({
  name: "BeginLink",
  capability: "account",
  input: Schema.Struct({}),
  success: Leave,
  errors: Schema.Union([SignOnUnavailable, RateLimited, Forbidden, NotFound]),
})

export const Unlink = contract({
  name: "Unlink",
  capability: "account",
  input: Schema.Struct({
    provider: Schema.String.pipe(Schema.check(Schema.isMaxLength(2_000))),
    subject: Schema.String.pipe(Schema.check(Schema.isMaxLength(1_000))),
  }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, StillNeeded, NotFound]),
})

// ---------------------------------------------------------------------------------------------
// Admin pages. NotFound without accounts too.

const Link = Schema.Struct({ url: Schema.RedactedFromValue(Schema.String) })
const refusedToAdmins = Schema.Union([Forbidden, NotFound])

/** Longer than any username, and as long as a name may be. */
export const longestFilter = 64
const Filter = Schema.NullOr(Schema.String.pipe(Schema.check(Schema.isMaxLength(longestFilter))))

export const GetUsers = contract({
  name: "GetUsers",
  capability: "admin",
  input: Schema.Struct({ after: Filter, search: Filter }),
  success: Schema.Struct({ items: Schema.Array(UserSummary), total: Schema.Int, next: Schema.NullOr(Schema.String) }),
  errors: refusedToAdmins,
})

/** Of one learner: their courses and how far they are. Nothing they wrote or answered. */
export const GetLearner = contract({
  name: "GetLearner",
  capability: "admin",
  input: Schema.Struct({ userId: UserId }),
  success: LearnerCourses,
  errors: refusedToAdmins,
})

export const GetCourseReports = contract({
  name: "GetCourseReports",
  capability: "admin",
  input: Schema.Struct({}),
  success: Schema.Array(CourseReport),
  errors: refusedToAdmins,
})

/** `after` is a username, as for the list of users. */
export const GetCourseLearners = contract({
  name: "GetCourseLearners",
  capability: "admin",
  input: Schema.Struct({ courseId: CourseId, after: Filter }),
  success: CourseLearners,
  errors: refusedToAdmins,
})

export const GetInvites = contract({
  name: "GetInvites",
  capability: "admin",
  input: Schema.Struct({}),
  success: Schema.Array(InviteSummary),
  errors: refusedToAdmins,
})

export const GetAuditLog = contract({
  name: "GetAuditLog",
  capability: "admin",
  input: Schema.Struct({ before: Schema.NullOr(Schema.Int), user: Filter, action: Schema.NullOr(AuditAction) }),
  success: Schema.Struct({ items: Schema.Array(AuditSummary), total: Schema.Int, next: Schema.NullOr(Schema.Int) }),
  errors: refusedToAdmins,
})

const Role = Schema.Literals(["admin", "user"])

export const CreateInvite = contract({
  name: "CreateInvite",
  capability: "admin",
  input: Schema.Struct({ role: Role }),
  success: Link,
  errors: refusedToAdmins,
})

export const RevokeInvite = contract({
  name: "RevokeInvite",
  capability: "admin",
  input: Schema.Struct({ id: Digest }),
  success: Schema.Null,
  errors: refusedToAdmins,
})

export const CreateReset = contract({
  name: "CreateReset",
  capability: "admin",
  input: Schema.Struct({ userId: UserId }),
  success: Link,
  errors: refusedToAdmins,
})

export const RemoveTotp = contract({
  name: "RemoveTotp",
  capability: "admin",
  input: Schema.Struct({ userId: UserId }),
  success: Schema.Null,
  errors: refusedToAdmins,
})

export const SetDisabled = contract({
  name: "SetDisabled",
  capability: "admin",
  input: Schema.Struct({ userId: UserId, disabled: Schema.Boolean }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, StillNeeded, NotFound]),
})

export const SetRole = contract({
  name: "SetRole",
  capability: "admin",
  input: Schema.Struct({ userId: UserId, role: Role }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, StillNeeded, NotLinked, NotFound]),
})
