/**
 * Every runtime setting, validated at boot. A missing required value fails startup with the
 * key name. Insecure combinations are refused, never warned about (checked in AppConfigLive):
 *   APP_ENV=production refuses AUTH_MODE=dev-learner, and requires PUBLIC_ORIGIN https,
 *   COMPILER_URL https with COMPILER_CA_FILE,
 *   ADMIN_REQUIRE_SSO=true and OIDC configured, and refuses a compiler whose health check
 *   reports the dev jail.
 * Env names carry no product name, so renaming the product never touches deployments.
 */
import { Config, Schema } from "effect"

export const AppConfig = Config.all({
  env: Config.Literals(["production", "development"], "APP_ENV").pipe(Config.withDefault("production" as const)),
  publicOrigin: Config.URL("PUBLIC_ORIGIN"),
  dataDir: Config.String("DATA_DIR").pipe(Config.withDefault("/data")),
  catalogDir: Config.String("CATALOG_DIR").pipe(Config.withDefault("/app/catalog")),
  /**
   * "accounts": sessions, sign-in, invites (phase 6 on). "dev-learner": every request is one
   * fixed development learner (phases 3 to 5). Refused with APP_ENV=production. The default is
   * accounts, so forgetting the variable can never open the app.
   */
  authMode: Config.Literals(["accounts", "dev-learner"], "AUTH_MODE").pipe(Config.withDefault("accounts" as const)),
  adminRequireSso: Config.Boolean("ADMIN_REQUIRE_SSO").pipe(Config.withDefault(true)),
  passwordLogin: Config.Boolean("PASSWORD_LOGIN").pipe(Config.withDefault(true)),
  oidc: Config.all({
    issuer: Config.URL("OIDC_ISSUER"),
    clientId: Config.String("OIDC_CLIENT_ID"),
    clientSecret: Config.Redacted("OIDC_CLIENT_SECRET"),
    label: Config.String("OIDC_LABEL").pipe(Config.withDefault("SSO")),
  }).pipe(Config.option),
  trustedProxies: Config.Array(Schema.String, "TRUSTED_PROXIES").pipe(Config.withDefault([])),
  trustedProxyHops: Config.Int("TRUSTED_PROXY_HOPS").pipe(Config.withDefault(1)),
  /** 32 bytes, base64. Seals TOTP secrets and the OIDC state cookie. */
  secretKey: Config.Redacted("SECRET_KEY"),
  compiler: Config.all({
    url: Config.URL("COMPILER_URL"),
    token: Config.Redacted("COMPILER_TOKEN"),
    caFile: Config.String("COMPILER_CA_FILE").pipe(Config.option),
    concurrency: Config.Int("COMPILE_CONCURRENCY").pipe(Config.withDefault(2)),
    queue: Config.Int("COMPILE_QUEUE").pipe(Config.withDefault(16)),
    timeoutMs: Config.Int("COMPILE_TIMEOUT_MS").pipe(Config.withDefault(20_000)),
  }),
  artifactCacheBytes: Config.Int("ARTIFACT_CACHE_BYTES").pipe(Config.withDefault(1024 * 1024 * 1024)),
})

export type AppConfigShape = Config.Success<typeof AppConfig>
