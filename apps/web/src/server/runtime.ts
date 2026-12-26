/**
 * Composition root. The ONLY module that imports @workspace/infra. Builds one ManagedRuntime
 * per process; server functions and server routes run every Effect through it.
 *
 * Boot fails (non-zero exit, health check never green) when: configuration is invalid
 * (including AUTH_MODE=dev-learner with APP_ENV=production), migrations fail, a catalog bundle
 * does not decode or index, a licence text is missing, or every compile worker answers with the
 * wrong jail or without a profile a registered technology needs.
 */

import { changelog } from "virtual:changelog"
import {
  Accounts,
  AccountsLive,
  AdministrationLive,
  type Auth,
  AuthLive,
  DevLearnerAuthLive,
  type DevLearnerRefused,
  type Execution,
  ExecutionLive,
  type LearnerDirectory,
  type Learning,
  LearningLive,
  SingleSignOnLive,
} from "@workspace/app"
import { type Feedback, FeedbackLive } from "@workspace/app/feedback"
import { brand } from "@workspace/brand"
import {
  AccountCryptoLive,
  AccountStoreSql,
  type AppConfigShape,
  ArtifactStoreFs,
  AuditLogSql,
  CatalogFromBundles,
  CompileLogSql,
  CompileWorkersRemote,
  databaseAnswers,
  databaseFile,
  FeedbackStoreSql,
  IdentityProviderOidc,
  LearnerDirectorySql,
  LearnerReportsSql,
  LearningStoreSql,
  PasswordsLive,
  parseProxies,
  RateLimitsMemory,
  Settings,
  SettingsLive,
  type SiteFiles,
  SiteFilesFromDisk,
  sqlLayer,
  TechnologiesStatic,
} from "@workspace/infra"
import { Effect, Layer, Logger, ManagedRuntime, Option, Redacted } from "effect"
import { technologies } from "../technologies.ts"
import { CodePicturesLive } from "./code-pictures.ts"
import { Release, releaseOf } from "./release.ts"
import { signOnCallback } from "./sign-on-path.ts"

export { SiteFiles } from "@workspace/infra"
export { Release } from "./release.ts"

/** Every port, built from the validated settings. */
const Ports = Layer.unwrap(
  Settings.use((settings) =>
    Effect.succeed(
      Layer.mergeAll(
        LearnerDirectorySql,
        AccountStoreSql(settings.secretKey),
        AuditLogSql,
        LearningStoreSql,
        LearnerReportsSql,
        FeedbackStoreSql,
        CompileLogSql,
        ArtifactStoreFs({ directory: `${settings.dataDir}/artifacts`, maxBytes: settings.artifactCacheBytes }),
        CompileWorkersRemote({
          ...settings.compiler,
          production: settings.env === "production",
          profiles: technologies.map(({ compile }) => compile.profile),
        }),
        RateLimitsMemory,
        CatalogFromBundles(settings.catalogDir, technologies),
        TechnologiesStatic(technologies),
        CodePicturesLive,
      ).pipe(Layer.provideMerge(sqlLayer(databaseFile(settings.dataDir))), Layer.provide(AccountCryptoLive)),
    ),
  ),
)

/**
 * Accounts, with single sign-on when an issuer is configured, or one development learner and none of these
 * services: the calls that need one look for
 * it and say "not found" (rpc.server.ts).
 */
const AuthByMode = Layer.unwrap(
  Settings.use((settings) => {
    const { publicOrigin, secretKey } = settings
    const oidc = Option.getOrNull(settings.oidc)
    const rules = { ...settings, provider: oidc?.issuer.href ?? null }
    const SignOn =
      oidc === null
        ? Layer.empty
        : SingleSignOnLive({ ...settings, label: settings.oidcLabel, secretKey }).pipe(
            Layer.provide(IdentityProviderOidc({ ...oidc, redirectUri: new URL(signOnCallback, publicOrigin) })),
          )
    const WithAccounts = Layer.mergeAll(
      AuthLive(settings),
      AccountsLive({ ...rules, issuer: brand.title }),
      AdministrationLive(rules),
      SignOn,
    ).pipe(Layer.provide([AccountCryptoLive, PasswordsLive]))
    const auth: Layer.Layer<Auth, DevLearnerRefused, Layer.Services<typeof WithAccounts> | LearnerDirectory> =
      settings.authMode === "dev-learner" ? DevLearnerAuthLive(settings.env) : WithAccounts
    return Effect.succeed(auth)
  }),
)

const ExecutionBySettings = Layer.unwrap(Settings.use(({ compiler }) => Effect.succeed(ExecutionLive(compiler))))

const FeedbackBySettings = Layer.unwrap(Settings.use((settings) => Effect.succeed(FeedbackLive(settings))))

const SiteFilesBySettings = Layer.unwrap(Settings.use((settings) => Effect.succeed(SiteFilesFromDisk(settings))))

const ReleaseBySettings = Layer.effect(
  Release,
  Settings.use((settings) => Effect.succeed(releaseOf(changelog, settings))),
)

const AppLive = Layer.mergeAll(
  LearningLive,
  FeedbackBySettings,
  ExecutionBySettings,
  AuthByMode,
  SiteFilesBySettings,
  ReleaseBySettings,
).pipe(
  Layer.provideMerge(Ports),
  Layer.provideMerge(SettingsLive),
  // Merged, not only provided: what runs on the runtime later logs with it too.
  Layer.provideMerge(Logger.layer([Logger.consoleJson])),
)

/** What server functions and routes may use. The runtime holds the ports too, for `health` alone. */
export type AppServices = Learning | Feedback | Execution | Auth | SiteFiles | Release

const full = ManagedRuntime.make(AppLive)

export const runtime: ManagedRuntime.ManagedRuntime<AppServices, unknown> = full

/**
 * On a server without an admin: the link that makes the first one. The log is where whoever runs the
 * server can read it and visitors cannot. It is the only secret that is ever logged.
 */
const offerSetup = Effect.gen(function* () {
  const accounts = yield* Effect.serviceOption(Accounts)
  if (Option.isNone(accounts)) return
  const link = yield* accounts.value.bootstrap
  if (Option.isNone(link)) return
  yield* Effect.logWarning(
    "There is no admin yet. Open setupUrl to make the first account. It works once, for a day.",
  ).pipe(Effect.annotateLogs({ setupUrl: Redacted.value(link.value).href }))
})

/** Builds everything, or fails with the reason. */
export const boot = () => full.runPromise(Effect.andThen(offerSetup, Settings.use(Effect.succeed)))
export const health = () => full.runPromise(databaseAnswers)

/** Whose X-Forwarded-For to believe. The settings were checked at boot. */
export const trustedProxies = ({ trustedProxies, trustedProxyHops }: AppConfigShape) => ({
  list: Option.getOrThrow(parseProxies(trustedProxies)),
  hops: trustedProxyHops,
})
