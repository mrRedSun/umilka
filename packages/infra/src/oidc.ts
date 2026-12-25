/**
 * One OpenID Connect issuer, through openid-client: authorization code with PKCE, the client secret in
 * the Authorization header, and the ID token checked against the issuer's published keys.
 *
 * What the issuer says about itself is asked for when it is first needed, so the app starts, and
 * passwords work, while the issuer is down. It is asked again after an hour, and after anything that
 * went wrong: then its keys may be new.
 */
import { type Identity, IdentityProvider, type SignOnProof, SignOnRefused, SignOnUnavailable } from "@workspace/app"
import { Clock, Effect, Layer, Redacted } from "effect"
import * as client from "openid-client"

export interface OidcOptions {
  readonly issuer: URL
  readonly clientId: string
  readonly clientSecret: Redacted.Redacted<string>
  /** Registered at the issuer, exactly like this. */
  readonly redirectUri: URL
}

const knownForMs = 60 * 60 * 1_000
const timeoutSeconds = 10

/** What went wrong, for the log: the library's codes, never what was sent. */
const about = (cause: unknown): Readonly<Record<string, string>> => {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: any object can be asked for a name, and what it gives stays unknown
  const { name, code, error, status } = Object(cause) as Readonly<Record<string, unknown>>
  return Object.fromEntries(
    Object.entries({ name, code, error, status }).flatMap(([key, value]) =>
      typeof value === "string" || typeof value === "number" ? [[key, String(value)]] : [],
    ),
  )
}

/** The issuer answered, and the answer means this visitor is not let in. Everything else is trouble with the issuer. */
const isRefusal = (cause: unknown): boolean => {
  if (cause instanceof client.AuthorizationResponseError) return true
  if (cause instanceof client.ResponseBodyError) return cause.error === "invalid_grant"
  return (
    cause instanceof client.ClientError &&
    [
      ...["OAUTH_JWT_CLAIM_COMPARISON_FAILED", "OAUTH_JWT_TIMESTAMP_CHECK_FAILED", "OAUTH_KEY_SELECTION_FAILED"],
      ...["OAUTH_INVALID_RESPONSE", "OAUTH_UNSUPPORTED_OPERATION"],
    ].includes(cause.code ?? "")
  )
}

export const IdentityProviderOidc = ({
  issuer,
  clientId,
  clientSecret,
  redirectUri,
}: OidcOptions): Layer.Layer<IdentityProvider> =>
  Layer.sync(IdentityProvider, () => {
    let known: { readonly until: number; readonly configuration: Promise<client.Configuration> } | null = null
    const discover = () =>
      client.discovery(
        issuer,
        clientId,
        { client_secret: Redacted.value(clientSecret) },
        client.ClientSecretBasic(Redacted.value(clientSecret)),
        {
          timeout: timeoutSeconds,
          execute: [
            // Without this the library trusts TLS alone and does not look at the signature.
            client.enableNonRepudiationChecks,
            // Only the configuration decides, and it takes http on this machine in development alone.
            ...(issuer.protocol === "http:" ? [client.allowInsecureRequests] : []),
          ],
        },
      )
    /** Several visitors at once ask the issuer once. */
    const configuration = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      if (known === null || known.until <= now) known = { until: now + knownForMs, configuration: discover() }
      const { configuration } = known
      return yield* Effect.tryPromise({ try: () => configuration, catch: (cause) => cause })
    })
    const forget = Effect.sync(() => {
      known = null
    })
    const trouble = (cause: unknown) =>
      Effect.logError("the identity provider did not answer as it should").pipe(
        Effect.annotateLogs(about(cause)),
        Effect.andThen(forget),
        Effect.andThen(new SignOnUnavailable()),
      )

    return IdentityProvider.of({
      id: issuer.href,

      begin: ({ state, nonce, verifier }) =>
        Effect.gen(function* () {
          const config = yield* configuration
          const challenge = yield* Effect.promise(() => client.calculatePKCECodeChallenge(Redacted.value(verifier)))
          return client.buildAuthorizationUrl(config, {
            ...{ redirect_uri: redirectUri.href, response_type: "code", scope: "openid", state, nonce },
            ...{ code_challenge: challenge, code_challenge_method: "S256" },
          })
        }).pipe(Effect.catch(trouble)),

      finish: (query, { state, nonce, verifier }: SignOnProof) =>
        Effect.gen(function* () {
          const config = yield* configuration
          const back = new URL(redirectUri)
          back.search = Redacted.value(query)
          const tokens = yield* Effect.tryPromise({
            try: () =>
              client.authorizationCodeGrant(config, back, {
                ...{ expectedState: state, expectedNonce: nonce, pkceCodeVerifier: Redacted.value(verifier) },
                idTokenExpected: true,
              }),
            catch: (cause) => cause,
          })
          const subject = tokens.claims()?.sub
          if (subject === undefined || subject === "") return yield* new SignOnRefused({ cancelled: false })
          return { provider: issuer.href, subject } satisfies Identity
        }).pipe(
          Effect.catch((cause): Effect.Effect<never, SignOnRefused | SignOnUnavailable> => {
            if (cause instanceof SignOnRefused) return Effect.fail(cause)
            if (!isRefusal(cause)) return trouble(cause)
            const cancelled = cause instanceof client.AuthorizationResponseError && cause.error === "access_denied"
            return Effect.logWarning("a single sign-on was refused").pipe(
              Effect.annotateLogs(about(cause)),
              Effect.andThen(forget),
              Effect.andThen(new SignOnRefused({ cancelled })),
            )
          }),
        ),
    })
  })
