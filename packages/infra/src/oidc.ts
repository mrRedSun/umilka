/**
 * The OpenID provider over HTTPS (OpenID Connect Core 1.0, authorization code flow with PKCE). The
 * endpoints come from the issuer's discovery document, the keys from its JWKS, each kept for an hour
 * and asked again sooner when a token names a key we do not have. The code is redeemed with
 * client_secret_basic. An ID token counts only when all of this holds:
 *
 *   - its signature verifies with one of the issuer's keys, by RS256, PS256, ES256 or EdDSA; never
 *     `none`, never a shared secret;
 *   - `iss` is the configured issuer, character for character;
 *   - `aud` is this client, or holds it with `azp` naming it;
 *   - `exp` is in the future and `iat` not, give or take a minute;
 *   - `sub` and `nonce` are there. The nonce is compared by the caller, which knows what it sent.
 */
import { IdentityProvider, SsoRefused, SsoUnavailable } from "@workspace/app"
import { Clock, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Digest, KeyFormat, Signature } from "effect/crypto"
import { Base64Url } from "effect/encoding"

export interface OidcOptions {
  /** As the provider writes it in `iss`: compared as text, so a trailing slash matters. */
  readonly issuer: string
  readonly clientId: string
  readonly clientSecret: Redacted.Redacted<string>
  /** How long one request to the provider may take. */
  readonly timeoutMs?: number
}

const Discovery = Schema.Struct({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  jwks_uri: Schema.String,
})
const Jwk = Schema.Struct({
  kty: Schema.String,
  kid: Schema.optional(Schema.String),
  use: Schema.optional(Schema.String),
  alg: Schema.optional(Schema.String),
  n: Schema.optional(Schema.String),
  e: Schema.optional(Schema.String),
  crv: Schema.optional(Schema.String),
  x: Schema.optional(Schema.String),
  y: Schema.optional(Schema.String),
})
type Jwk = typeof Jwk.Type
const Jwks = Schema.Struct({ keys: Schema.Array(Schema.Unknown) })
const TokenAnswer = Schema.Struct({ id_token: Schema.String })
const Header = Schema.Struct({ alg: Schema.String, kid: Schema.optional(Schema.String) })
const Claims = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(255))),
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  azp: Schema.optional(Schema.String),
  exp: Schema.Number,
  iat: Schema.Number,
  nonce: Schema.String,
})

const decodeDiscovery = Schema.decodeUnknownOption(Discovery)
const decodeJwk = Schema.decodeUnknownOption(Jwk)
const decodeJwks = Schema.decodeUnknownOption(Jwks)
const decodeToken = Schema.decodeUnknownOption(TokenAnswer)
const decodeHeader = Schema.decodeUnknownOption(Schema.fromJsonString(Header))
const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(Claims))

const hourMs = 60 * 60 * 1000
/** How often an unknown key may make us ask for the keys again. */
const refetchMs = 60 * 1000
const skewS = 60

const text = new TextDecoder()

/** Bits in an RSA modulus given in base64url, without leading zeros. */
const modulusBits = (n: string): number => {
  const bytes = Base64Url.decode(n)
  if (bytes._tag === "Failure") return 0
  let i = 0
  while (i < bytes.success.length && bytes.success[i] === 0) i++
  return (bytes.success.length - i) * 8
}

/** The algorithm a key is for, by the JOSE name in the token's header. None for anything else. */
const algorithmOf = (alg: string, jwk: Jwk): Option.Option<Signature.Algorithm> => {
  if (jwk.use !== undefined && jwk.use !== "sig") return Option.none()
  if (jwk.alg !== undefined && jwk.alg !== alg) return Option.none()
  switch (alg) {
    case "RS256":
    case "PS256": {
      if (jwk.kty !== "RSA" || jwk.n === undefined) return Option.none()
      const modulusLength = modulusBits(jwk.n)
      if (modulusLength < 2048) return Option.none()
      return Option.some(
        alg === "RS256"
          ? Signature.rsaPkcs1v15({ hash: Digest.sha256, modulusLength })
          : Signature.rsaPss({ hash: Digest.sha256, modulusLength }),
      )
    }
    case "ES256":
      return jwk.kty === "EC" && jwk.crv === "P-256" ? Option.some(Signature.ecdsaP256) : Option.none()
    case "EdDSA":
      return jwk.kty === "OKP" && jwk.crv === "Ed25519" ? Option.some(Signature.ed25519) : Option.none()
    default:
      return Option.none()
  }
}

interface Cached<A> {
  readonly value: A
  readonly at: number
}

export const IdentityProviderHttp = (options: OidcOptions): Layer.Layer<IdentityProvider, never, Signature.Signature> =>
  Layer.effect(
    IdentityProvider,
    Effect.gen(function* () {
      const signatures = yield* Signature.Signature
      const timeoutMs = options.timeoutMs ?? 10_000
      const base = options.issuer.replace(/\/$/, "")

      /** Any answer that is not a 2xx is the provider's to explain; we say only that it would not. */
      const request = (url: string, init: RequestInit = {}) =>
        Effect.tryPromise({
          try: async (signal) => {
            const answer = await fetch(url, {
              ...init,
              redirect: "error",
              signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
            })
            const body: unknown = await answer.json().catch(() => null)
            return { status: answer.status, body }
          },
          catch: () => new SsoUnavailable(),
        })
      const getJson = (url: string) =>
        Effect.flatMap(request(url, { headers: { accept: "application/json" } }), ({ status, body }) =>
          status === 200 ? Effect.succeed(body) : Effect.fail(new SsoUnavailable()),
        )

      let discovery: Cached<typeof Discovery.Type> | null = null
      const discover = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        if (discovery !== null && now - discovery.at < hourMs) return discovery.value
        const found = decodeDiscovery(yield* getJson(`${base}/.well-known/openid-configuration`))
        // A document that names another issuer is not this provider's.
        if (Option.isNone(found) || found.value.issuer !== options.issuer) {
          yield* Effect.logWarning("the OpenID provider's discovery document is not for OIDC_ISSUER")
          return yield* new SsoUnavailable()
        }
        discovery = { value: found.value, at: now }
        return found.value
      })

      let keys: Cached<ReadonlyArray<Jwk>> | null = null
      const fetchKeys = Effect.gen(function* () {
        const { jwks_uri } = yield* discover
        const found = decodeJwks(yield* getJson(jwks_uri))
        if (Option.isNone(found)) return yield* new SsoUnavailable()
        const parsed = found.value.keys.flatMap((key) => Option.toArray(decodeJwk(key)))
        keys = { value: parsed, at: yield* Clock.currentTimeMillis }
        return parsed
      })
      /** The keys we have, or new ones when they are old or none of them is `kid`. */
      const keysFor = (kid: string | undefined) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const matches = (list: ReadonlyArray<Jwk>) => list.filter((key) => kid === undefined || key.kid === kid)
          if (keys !== null && now - keys.at < hourMs) {
            const found = matches(keys.value)
            if (found.length > 0 || now - keys.at < refetchMs) return found
          }
          return matches(yield* fetchKeys)
        })

      const refused = (reason: string) => new SsoRefused({ reason })

      const verify = (idToken: string) =>
        Effect.gen(function* () {
          const parts = idToken.split(".")
          if (parts.length !== 3) return yield* refused("not a JWS")
          const [head = "", body = "", sig = ""] = parts
          const headerBytes = Base64Url.decode(head)
          const bodyBytes = Base64Url.decode(body)
          const signature = Base64Url.decode(sig)
          if (headerBytes._tag === "Failure" || bodyBytes._tag === "Failure" || signature._tag === "Failure") {
            return yield* refused("not base64url")
          }
          const header = decodeHeader(text.decode(headerBytes.success))
          if (Option.isNone(header)) return yield* refused("no header")
          const { alg, kid } = header.value
          const signed = new TextEncoder().encode(`${head}.${body}`)
          let verified = false
          for (const jwk of yield* keysFor(kid)) {
            const algorithm = algorithmOf(alg, jwk)
            if (Option.isNone(algorithm)) continue
            const ok = yield* KeyFormat.decodePublic(KeyFormat.jwk, algorithm.value, jwk as KeyFormat.JsonWebKey).pipe(
              Effect.flatMap((key) => signatures.verify(key, signature.success, signed)),
              Effect.orElseSucceed(() => false),
            )
            if (ok) {
              verified = true
              break
            }
          }
          if (!verified) return yield* refused(`no key of the issuer verifies it (${alg})`)

          const claims = decodeClaims(text.decode(bodyBytes.success))
          if (Option.isNone(claims)) return yield* refused("its claims are incomplete")
          const { iss, sub, aud, azp, exp, iat, nonce } = claims.value
          if (iss !== options.issuer) return yield* refused("another issuer")
          const audiences = typeof aud === "string" ? [aud] : aud
          if (!audiences.includes(options.clientId)) return yield* refused("another audience")
          if (audiences.length > 1 && azp !== options.clientId) return yield* refused("another authorized party")
          const nowS = (yield* Clock.currentTimeMillis) / 1000
          if (exp <= nowS - skewS) return yield* refused("expired")
          if (iat > nowS + skewS) return yield* refused("issued in the future")
          return { issuer: iss, subject: sub, nonce }
        })

      return IdentityProvider.of({
        issuer: options.issuer,

        authorizationUrl: ({ state, nonce, codeChallenge, redirectUri }) =>
          Effect.map(discover, ({ authorization_endpoint }) => {
            const url = new URL(authorization_endpoint)
            const params = {
              response_type: "code",
              client_id: options.clientId,
              redirect_uri: redirectUri,
              scope: "openid",
              state,
              nonce,
              code_challenge: codeChallenge,
              code_challenge_method: "S256",
            }
            for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
            return url
          }),

        redeem: ({ code, codeVerifier, redirectUri }) =>
          Effect.gen(function* () {
            const { token_endpoint } = yield* discover
            const basic = Buffer.from(
              `${encodeURIComponent(options.clientId)}:${encodeURIComponent(Redacted.value(options.clientSecret))}`,
            ).toString("base64")
            const { status, body } = yield* request(token_endpoint, {
              method: "POST",
              headers: {
                accept: "application/json",
                authorization: `Basic ${basic}`,
                "content-type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({
                grant_type: "authorization_code",
                code,
                redirect_uri: redirectUri,
                code_verifier: Redacted.value(codeVerifier),
              }).toString(),
            })
            if (status >= 500) return yield* new SsoUnavailable()
            const answer = decodeToken(body)
            if (status !== 200 || Option.isNone(answer)) return yield* refused(`the token endpoint said ${status}`)
            return yield* verify(answer.value.id_token)
          }).pipe(
            Effect.tapErrorTag("SsoRefused", ({ reason }) => Effect.logWarning("an ID token was refused", { reason })),
          ),
      })
    }),
  )
