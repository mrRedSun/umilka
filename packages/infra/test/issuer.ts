/**
 * An OpenID Connect issuer for tests: discovery, keys, an authorize endpoint that lets the person in
 * `person` in without asking, and a token endpoint that checks the client, the code and PKCE. Every way
 * an issuer or somebody in between can be wrong is a knob.
 */
import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto"
import { createServer, type IncomingMessage } from "node:http"

export const client = { id: "umilka", secret: "a secret, with: signs & spaces" } as const

interface Key {
  readonly kid: string
  readonly privateKey: KeyObject
  readonly jwk: object
}
const makeKey = (): Key => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  const kid = randomBytes(4).toString("hex")
  return { kid, privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" } }
}

interface Grant {
  readonly subject: string
  readonly challenge: string
  readonly redirectUri: string
  readonly nonce: string | null
}

const text = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

/** What a test changes. All of it is put back by `behave`. */
interface Knobs {
  /** Claims written over the right ones. */
  claims: Readonly<Record<string, unknown>>
  /** Changes the finished token. */
  token: (idToken: string) => string
  /** Signs with a key nobody published, under the published key's name. */
  forged: boolean
  /** Asked to let the visitor in, the person says no. */
  declines: boolean
  /** Answers nothing but errors. */
  broken: boolean
  /** Never answers at the token endpoint. */
  silent: boolean
  /** Who is signed in at the issuer. */
  person: string
  /** Changes the address the browser is sent back to. */
  back: (url: URL) => URL
}
const wellBehaved = (): Knobs => ({
  claims: {},
  token: (idToken) => idToken,
  forged: false,
  declines: false,
  broken: false,
  silent: false,
  person: "person-1",
  back: (url) => url,
})

export interface Issuer {
  readonly url: string
  readonly knobs: Knobs
  readonly behave: () => void
  /** New keys from now on. The old ones are gone. */
  readonly rotate: () => void
  /** Every request so far, as `METHOD /path`. */
  readonly asked: Array<string>
  /** The last authorization request's parameters. */
  readonly lastRequest: () => URLSearchParams
  readonly stop: () => Promise<void>
}

const bodyOf = async (request: IncomingMessage) => {
  let body = ""
  for await (const chunk of request.setEncoding("utf8")) body += chunk
  return new URLSearchParams(body)
}

/** `publicUrl` is its address when something in front of it speaks TLS. */
export const startIssuer = async (port = 0, publicUrl?: string): Promise<Issuer> => {
  const knobs = wellBehaved()
  const asked: Array<string> = []
  const grants = new Map<string, Grant>()
  let key = makeKey()
  let last = new URLSearchParams()
  let url = ""

  const idToken = ({ subject, nonce }: Grant): string => {
    const now = Math.floor(Date.now() / 1_000)
    const claims = { iss: url, sub: subject, aud: client.id, iat: now, exp: now + 300, nonce, ...knobs.claims }
    const signed = `${text({ alg: "ES256", kid: key.kid })}.${text(claims)}`
    const signer = knobs.forged ? makeKey() : key
    const signature = sign("sha256", Buffer.from(signed), { key: signer.privateKey, dsaEncoding: "ieee-p1363" })
    return knobs.token(`${signed}.${signature.toString("base64url")}`)
  }

  const token = (body: URLSearchParams, authorization: string | undefined): readonly [number, object] => {
    const [id = "", secret = ""] = Buffer.from((authorization ?? "").replace(/^Basic /, ""), "base64")
      .toString()
      .split(":")
      .map((part) => decodeURIComponent(part.replaceAll("+", " ")))
    if (id !== client.id || secret !== client.secret) return [401, { error: "invalid_client" }]
    const code = body.get("code") ?? ""
    const grant = grants.get(code)
    // Once, right or wrong.
    grants.delete(code)
    const challenge = createHash("sha256")
      .update(body.get("code_verifier") ?? "")
      .digest("base64url")
    if (grant === undefined || grant.challenge !== challenge || grant.redirectUri !== body.get("redirect_uri")) {
      return [400, { error: "invalid_grant" }]
    }
    return [200, { access_token: "unused", token_type: "Bearer", expires_in: 60, id_token: idToken(grant) }]
  }

  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "/", url)
    asked.push(`${request.method} ${pathname}`)
    const json = (status: number, body: object) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
      response.end(JSON.stringify(body))
    }
    if (knobs.broken) return json(500, { error: "server_error" })
    switch (pathname) {
      case "/.well-known/openid-configuration":
        return json(200, {
          ...{ issuer: url, authorization_endpoint: `${url}/authorize`, token_endpoint: `${url}/token` },
          ...{ jwks_uri: `${url}/keys`, response_types_supported: ["code"], subject_types_supported: ["public"] },
          ...{ id_token_signing_alg_values_supported: ["ES256"], code_challenge_methods_supported: ["S256"] },
        })
      case "/keys":
        return json(200, { keys: [key.jwk] })
      case "/authorize": {
        last = searchParams
        const redirectUri = searchParams.get("redirect_uri") ?? ""
        const back = new URL(redirectUri)
        back.searchParams.set("state", searchParams.get("state") ?? "")
        if (knobs.declines) back.searchParams.set("error", "access_denied")
        else {
          const code = randomBytes(16).toString("hex")
          grants.set(code, {
            subject: knobs.person,
            challenge: searchParams.get("code_challenge") ?? "",
            redirectUri,
            nonce: searchParams.get("nonce"),
          })
          back.searchParams.set("code", code)
        }
        response.writeHead(302, { location: knobs.back(back).href })
        return response.end()
      }
      case "/token":
        if (knobs.silent) return
        return void bodyOf(request).then((body) => json(...token(body, request.headers.authorization)))
      default:
        return json(404, {})
    }
  })
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve))
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  url = publicUrl ?? `http://127.0.0.1:${address.port}`
  return {
    url,
    knobs,
    behave: () => void Object.assign(knobs, wellBehaved()),
    rotate: () => {
      key = makeKey()
    },
    asked,
    lastRequest: () => last,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}
