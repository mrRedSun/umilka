/** Accounts on SQLite with everything real but the cost of a password hash. */
import {
  Accounts,
  AccountsLive,
  AccountsOwner,
  AccountsOwnerLive,
  AdministrationLive,
  Auth,
  AuthLive,
  type Client,
  Courses,
  IdentityProvider,
  SignOnUnavailable,
  SingleSignOnLive,
  totpCode,
  totpStepAt,
} from "@workspace/app"
import { type Catalog, DisplayName, type Role, Username } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Redacted } from "effect"
import { Kdf, Password } from "effect/crypto"
import { KdfLive } from "../src/crypto.ts"
import {
  AccountCryptoLive,
  AccountStoreSql,
  AuditLogSql,
  LearnerDirectorySql,
  LearnerReportsSql,
  LearningStoreSql,
  RateLimitsMemory,
  sqlLayer,
} from "../src/index.ts"
import { digestsOf } from "./support.ts"

export const publicOrigin = new URL("https://learn.example.org")
export const secretKey = Redacted.make(Buffer.alloc(32, 7).toString("base64"))

/** The least argon2id takes. What a hash costs is for the timing test and production. */
export const cheapPasswords = Password.layer({
  algorithm: Kdf.argon2id({ memory: 8, passes: 1, parallelism: 1 }),
}).pipe(Layer.provide(AccountCryptoLive))

/** The provider of the tests that need one without asking it anything. */
export const provider = "https://sso.example.org/"

export const makeAccounts = ({
  filename = ":memory:",
  adminRequireSso = false,
  passwordLogin = true,
  kdf = KdfLive,
  catalog = new Map(),
  identityProvider = Layer.succeed(IdentityProvider, {
    id: provider,
    begin: () => Effect.fail(new SignOnUnavailable()),
    finish: () => Effect.fail(new SignOnUnavailable()),
  }),
}: {
  readonly filename?: string
  readonly adminRequireSso?: boolean
  readonly passwordLogin?: boolean
  readonly kdf?: Layer.Layer<Kdf.Kdf>
  readonly identityProvider?: Layer.Layer<IdentityProvider>
  readonly catalog?: Catalog
} = {}) => {
  const rules = { publicOrigin, adminRequireSso, passwordLogin, provider }
  return Layer.mergeAll(
    AccountsLive({ ...rules, issuer: "umilka" }),
    AccountsOwnerLive({ publicOrigin }),
    AdministrationLive(rules),
    SingleSignOnLive({ ...rules, label: "Example", secretKey }).pipe(Layer.provide(identityProvider)),
    AuthLive({ adminRequireSso }),
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        AccountStoreSql(secretKey),
        AuditLogSql,
        LearnerDirectorySql,
        LearnerReportsSql,
        LearningStoreSql,
        RateLimitsMemory,
        Layer.succeed(Courses, { catalog, digests: digestsOf(catalog), diagrams: new Map() }),
      ),
    ),
    Layer.provide(cheapPasswords.pipe(Layer.provide(kdf))),
    Layer.provideMerge(AccountCryptoLive),
    Layer.provideMerge(sqlLayer(filename)),
  )
}

export const password = "correct horse battery"
export const secret = Redacted.make
export const from = (address: string, session: Redacted.Redacted<string> | null = null): Client => ({
  address,
  session: Option.fromNullishOr(session),
})
export const home = from("198.51.100.7")

export const accounts = <A, E, R>(f: (a: Accounts["Service"]) => Effect.Effect<A, E, R>) => Accounts.use(f)
export const owner = <A, E, R>(f: (a: AccountsOwner["Service"]) => Effect.Effect<A, E, R>) => AccountsOwner.use(f)

/** The token of a link, as the page reads it. */
export const tokenOf = (url: Redacted.Redacted<URL>) => secret(Redacted.value(url).hash.slice(1))

export const accept = (
  url: Redacted.Redacted<URL>,
  username: string,
  more: { readonly purpose?: "invite" | "setup"; readonly password?: string; readonly client?: Client } = {},
) =>
  accounts((a) =>
    a.createAccount(
      {
        token: tokenOf(url),
        purpose: more.purpose ?? "invite",
        username: Username.make(username),
        displayName: DisplayName.make(username.toUpperCase()),
        password: secret(more.password ?? password),
      },
      more.client ?? home,
    ),
  )

/** An account made the way every account is. Returns its first session. */
export const join = (username: string, role: Role = "user") =>
  Effect.map(
    Effect.flatMap(
      owner((o) => o.invite(role)),
      (url) => accept(url, username),
    ),
    ({ token }) => token,
  )

export const signIn = (
  username: string,
  options: { readonly password?: string; readonly totp?: string; readonly client?: Client } = {},
) =>
  accounts((a) =>
    a.signIn(
      { username, password: secret(options.password ?? password), totp: options.totp ?? null },
      options.client ?? home,
    ),
  )

/** Signed in, or the test is wrong. */
export const session = (...args: Parameters<typeof signIn>) =>
  Effect.flatMap(signIn(...args), (result) =>
    result._tag === "SignedIn" ? Effect.succeed(result.session.token) : Effect.die("a code was asked for"),
  )

export const own = (token: Redacted.Redacted<string>) =>
  Auth.use((auth) => auth.authorize(Option.some(token), "account"))

/** `ok`, or the tag of the error. */
export const outcome = <A, E extends { readonly _tag: string }, R>(run: Effect.Effect<A, E, R>) =>
  Effect.match(run, { onFailure: ({ _tag }): string => _tag, onSuccess: () => "ok" })

export const alive = (token: Redacted.Redacted<string>) => outcome(own(token))

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
export const fromBase32 = (text: string): Uint8Array => {
  const bits = [...text].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("")
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2))
}
export const secretIn = (uri: Redacted.Redacted<string>) =>
  fromBase32(new URL(Redacted.value(uri)).searchParams.get("secret") ?? "")

/** The code an authenticator shows now, or some steps from now. */
export const codeNow = (key: Uint8Array, steps = 0) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) => totpCode(key, totpStepAt(now) + steps))

/** Turns TOTP on with a code from the step before this one, so the present code is still unused. */
export const withTotp = (token: Redacted.Redacted<string>) =>
  Effect.gen(function* () {
    const a = yield* own(token)
    const { otpauthUri } = yield* accounts((s) => s.beginTotp(a))
    const key = secretIn(otpauthUri)
    const code = yield* codeNow(key, -1)
    yield* accounts((s) => s.confirmTotp(a, code, home))
    return key
  })
