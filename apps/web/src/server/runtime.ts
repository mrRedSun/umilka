/**
 * Composition root. The ONLY module that imports @workspace/infra. Builds one ManagedRuntime
 * per process; server functions and server routes run every Effect through it.
 *
 * Boot fails (non-zero exit, health check never green) when: configuration is invalid
 * (including AUTH_MODE=dev-learner with APP_ENV=production), migrations fail, a catalog bundle
 * does not decode or index, a licence text is missing, or the compile sandbox answers with the
 * wrong jail or without a profile a registered technology needs.
 */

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
import { brand } from "@workspace/brand"
import {
  AccountCryptoLive,
  AccountStoreSql,
  type AppConfigShape,
  ArtifactStoreFs,
  AuditLogSql,
  CatalogFromBundles,
  CompileLogSql,
  CompilerRemote,
  databaseAnswers,
  IdentityProviderHttp,
  LearnerDirectorySql,
  LearningStoreSql,
  PasswordsLive,
  parseProxies,
  RateLimitsMemory,
  SealerLive,
  Settings,
  SettingsLive,
  SignatureLive,
  type SiteFiles,
  SiteFilesFromDisk,
  sqlLayer,
  TechnologiesStatic,
} from "@workspace/infra"
import { Effect, Layer, Logger, ManagedRuntime, Option, Redacted } from "effect"
import { technologies } from "../technologies.ts"

export { SiteFiles } from "@workspace/infra"

/** Every port, built from the validated settings. */
const Ports = Layer.unwrap(
  Settings.use((settings) =>
    Effect.succeed(
      Layer.mergeAll(
        LearnerDirectorySql,
        AccountStoreSql(settings.secretKey),
        AuditLogSql,
        LearningStoreSql,
        CompileLogSql,
        ArtifactStoreFs({ directory: `${settings.dataDir}/artifacts`, maxBytes: settings.artifactCacheBytes }),
        CompilerRemote({
          ...settings.compiler,
          production: settings.env === "production",
          profiles: technologies.map(({ compile }) => compile.profile),
        }),
        RateLimitsMemory,
        CatalogFromBundles(settings.catalogDir, technologies),
        TechnologiesStatic(technologies),
      ).pipe(Layer.provideMerge(sqlLayer(`${settings.dataDir}/app.sqlite`)), Layer.provide(AccountCryptoLive)),
    ),
  ),
)

/**
 * Accounts, or one development learner and no Accounts service at all: the calls that need it look for
 * it and say "not found" (rpc.server.ts).
 */
const AuthByMode = Layer.unwrap(
  Settings.use((settings) => {
    /** Single sign-on where a provider is configured; otherwise no SingleSignOn service, as with Accounts. */
    const Sso = Option.match(settings.oidc, {
      onNone: () => Layer.empty,
      onSome: ({ issuer, clientId, clientSecret, label }) =>
        SingleSignOnLive({
          publicOrigin: settings.publicOrigin,
          label,
          adminRequireSso: settings.adminRequireSso,
        }).pipe(
          Layer.provide(IdentityProviderHttp({ issuer, clientId, clientSecret }).pipe(Layer.provide(SignatureLive))),
          Layer.provide(SealerLive(settings.secretKey)),
        ),
    })
    const WithAccounts = Layer.mergeAll(
      AuthLive(settings),
      AccountsLive({ publicOrigin: settings.publicOrigin, issuer: brand.title }),
      AdministrationLive({ publicOrigin: settings.publicOrigin }),
      Sso,
    ).pipe(Layer.provide([AccountCryptoLive, PasswordsLive]))
    const auth: Layer.Layer<Auth, DevLearnerRefused, Layer.Services<typeof WithAccounts> | LearnerDirectory> =
      settings.authMode === "dev-learner" ? DevLearnerAuthLive(settings.env) : WithAccounts
    return Effect.succeed(auth)
  }),
)

const ExecutionBySettings = Layer.unwrap(Settings.use(({ compiler }) => Effect.succeed(ExecutionLive(compiler))))

const SiteFilesBySettings = Layer.unwrap(Settings.use((settings) => Effect.succeed(SiteFilesFromDisk(settings))))

const AppLive = Layer.mergeAll(LearningLive, ExecutionBySettings, AuthByMode, SiteFilesBySettings).pipe(
  Layer.provideMerge(Ports),
  Layer.provideMerge(SettingsLive),
  // Merged, not only provided: what runs on the runtime later logs with it too.
  Layer.provideMerge(Logger.layer([Logger.consoleJson])),
)

/** What server functions and routes may use. The runtime holds the ports too, for `health` alone. */
export type AppServices = Learning | Execution | Auth | SiteFiles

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
