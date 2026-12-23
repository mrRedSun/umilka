/**
 * Server-function contracts: capability plus input, success and error schemas. Imported by
 * both sides (functions.ts on the server, components through `call`). Pure: schemas only.
 * No contract names a step kind, so a new kind needs no new contract.
 */

import {
  type Capability,
  CourseOverview,
  CourseSummary,
  Draft,
  Forbidden,
  LastWayIn,
  LessonPage,
  LinkInvalid,
  NotFound,
  OwnAccount,
  RateLimited,
  RecordResult,
  SignInFailed,
  SourceCredit,
  SsoUnavailable,
  TotpChanged,
  Unauthenticated,
  UsernameTaken,
} from "@workspace/app"
import {
  CompileRunRequest,
  CompileRunResult,
  CourseId,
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

export const GetCourses = contract({
  name: "GetCourses",
  capability: "learn",
  input: Schema.Struct({}),
  success: Schema.Array(CourseSummary),
  errors: Forbidden,
})

/** The course page. Holds progress only for a learner. */
export const GetCourse = contract({
  name: "GetCourse",
  capability: "public",
  input: Schema.Struct({ courseId: CourseId }),
  success: CourseOverview,
  errors: NotFound,
})

export const GetCredits = contract({
  name: "GetCredits",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Struct({
    sources: Schema.Array(SourceCredit),
    /** The npm packages in what the browser downloads, from the build's licence file. */
    packages: Schema.Array(Schema.Struct({ name: Schema.String, version: Schema.String, licence: Schema.String })),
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

const Public = Schema.Struct({ username: Schema.String, displayName: Schema.String })

/** For the header of every page. */
export const GetVisitor = contract({
  name: "GetVisitor",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Struct({
    learner: Schema.NullOr(Public),
    /** False with the development learner: then no account page exists. */
    accounts: Schema.Boolean,
    /** What the single sign-on button says, where there is single sign-on. */
    sso: Schema.NullOr(Schema.Struct({ label: Schema.String })),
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
  success: Schema.Struct({ username: Schema.NullOr(Schema.String) }),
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
  errors: Schema.Union([LinkInvalid, UsernameTaken, RateLimited, NotFound]),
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
    otherSessions: Schema.Int,
    admin: Schema.Boolean,
    password: Schema.Boolean,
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
// Administration. A link is shown once, to the admin who made it, and kept nowhere but as a hash.

const Role = Schema.Literals(["admin", "user"])
const OneTimeLink = Schema.Struct({ url: Schema.RedactedFromValue(Schema.String) })

export const GetAccounts = contract({
  name: "GetAccounts",
  capability: "admin",
  input: Schema.Struct({}),
  success: Schema.Array(
    Schema.Struct({
      id: UserId,
      username: Schema.String,
      displayName: Schema.String,
      role: Role,
      disabled: Schema.Boolean,
      totp: Schema.Boolean,
      createdAt: Schema.Int,
      you: Schema.Boolean,
    }),
  ),
  errors: Schema.Union([Forbidden, NotFound]),
})

export const CreateInvite = contract({
  name: "CreateInvite",
  capability: "admin",
  input: Schema.Struct({ role: Role }),
  success: OneTimeLink,
  errors: Schema.Union([Forbidden, NotFound]),
})

export const CreateReset = contract({
  name: "CreateReset",
  capability: "admin",
  input: Schema.Struct({ userId: UserId }),
  success: OneTimeLink,
  errors: Schema.Union([Forbidden, NotFound, OwnAccount]),
})

export const SetDisabled = contract({
  name: "SetDisabled",
  capability: "admin",
  input: Schema.Struct({ userId: UserId, disabled: Schema.Boolean }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, NotFound, OwnAccount]),
})

// ---------------------------------------------------------------------------------------------
// Single sign-on. The browser goes to the provider with a sealed cookie this call sets, and comes back
// to /auth/sso, which is a route, not a server function.

const GoToProvider = Schema.Struct({ redirect: Schema.String })

export const BeginSso = contract({
  name: "BeginSso",
  capability: "public",
  input: Schema.Union([
    Schema.Struct({
      intent: Schema.Literal("sign-in"),
      to: Schema.NullOr(Schema.String.pipe(Schema.check(Schema.isMaxLength(1000)))),
    }),
    Schema.Struct({
      intent: Schema.Literal("join"),
      token: LinkToken,
      purpose: Schema.Literals(["invite", "setup"]),
      username: Username,
      displayName: DisplayName,
    }),
  ]),
  success: GoToProvider,
  errors: Schema.Union([LinkInvalid, UsernameTaken, SsoUnavailable, NotFound]),
})

export const BeginSsoLink = contract({
  name: "BeginSsoLink",
  capability: "account",
  input: Schema.Struct({}),
  success: GoToProvider,
  errors: Schema.Union([Forbidden, Unauthenticated, SsoUnavailable, NotFound]),
})

export const GetIdentities = contract({
  name: "GetIdentities",
  capability: "account",
  input: Schema.Struct({}),
  success: Schema.Array(Schema.Struct({ issuer: Schema.String, subject: Schema.String, linkedAt: Schema.Int })),
  errors: Schema.Union([Forbidden, NotFound]),
})

export const UnlinkIdentity = contract({
  name: "UnlinkIdentity",
  capability: "account",
  input: Schema.Struct({
    issuer: Schema.String.pipe(Schema.check(Schema.isMaxLength(1000))),
    subject: Schema.String.pipe(Schema.check(Schema.isMaxLength(255))),
  }),
  success: Schema.Null,
  errors: Schema.Union([Forbidden, LastWayIn, NotFound]),
})
