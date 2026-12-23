/**
 * A small OpenID provider for tests: discovery, keys, an authorization page that asks who you are,
 * and a token endpoint that checks the client secret and PKCE. Its ID tokens can be spoiled on purpose,
 * one way at a time, to show that each is refused.
 */
import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"

export interface Spoil {
  readonly issuer?: string
  readonly audience?: string | ReadonlyArray<string>
  readonly azp?: string
  readonly expiresIn?: number
  readonly issuedIn?: number
  readonly nonce?: string
  /** Signed by a key the provider does not publish. */
  readonly foreignKey?: boolean
  /** `none`, with no signature at all. */
  readonly unsigned?: boolean
  /** The token endpoint answers with this status and no token. */
  readonly tokenStatus?: number
  /** The discovery document names another issuer. */
  readonly discoveredIssuer?: string
}

export interface Issuer {
  /** As it writes `iss`, with no trailing slash. */
  readonly url: string
  readonly clientId: string
  readonly clientSecret: string
  /** What the next tokens do wrong. Empty: nothing. */
  spoil: Spoil
  /** How many times each path was asked for. */
  readonly asked: Map<string, number>
  /** What a browser would do at the authorization page: sign in as `subject` and come back. */
  readonly authorize: (url: URL | string, subject: string) => { readonly code: string; readonly state: string }
  readonly stop: () => Promise<void>
}

const base64url = (bytes: Buffer | string) => Buffer.from(bytes).toString("base64url")

interface Grant {
  readonly subject: string
  readonly nonce: string
  readonly challenge: string
  readonly redirectUri: string
  readonly clientId: string
}

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Test identity provider</title></head><body><main>${body}</main></body></html>`

const escaped = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export const startIssuer = async (
  options: { readonly clientId?: string; readonly clientSecret?: string } = {},
): Promise<Issuer> => {
  const clientId = options.clientId ?? "umilka"
  const clientSecret = options.clientSecret ?? randomBytes(16).toString("hex")
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const foreign = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey
  const kid = randomBytes(6).toString("hex")
  const grants = new Map<string, Grant>()
  const asked = new Map<string, number>()
  let url = ""

  const idToken = (grant: Grant, spoil: Spoil) => {
    const now = Math.floor(Date.now() / 1000)
    const header = spoil.unsigned ? { alg: "none" } : { alg: "RS256", kid, typ: "JWT" }
    const claims = {
      iss: spoil.issuer ?? url,
      sub: grant.subject,
      aud: spoil.audience ?? grant.clientId,
      ...(spoil.azp === undefined ? {} : { azp: spoil.azp }),
      exp: now + (spoil.expiresIn ?? 300),
      iat: now + (spoil.issuedIn ?? 0),
      nonce: spoil.nonce ?? grant.nonce,
      email: `${grant.subject}@example.org`,
    }
    const signed = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`
    if (spoil.unsigned) return `${signed}.`
    const key: KeyObject = spoil.foreignKey ? foreign : privateKey
    return `${signed}.${base64url(sign("sha256", Buffer.from(signed), key))}`
  }

  const issueCode = (params: URLSearchParams, subject: string) => {
    const code = randomBytes(16).toString("base64url")
    grants.set(code, {
      subject,
      nonce: params.get("nonce") ?? "",
      challenge: params.get("code_challenge") ?? "",
      redirectUri: params.get("redirect_uri") ?? "",
      clientId: params.get("client_id") ?? "",
    })
    return code
  }

  const readBody = (request: IncomingMessage) =>
    new Promise<string>((resolve) => {
      let text = ""
      request.setEncoding("utf8").on("data", (chunk: string) => {
        text += chunk
      })
      request.on("end", () => resolve(text))
    })

  const json = (response: ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
  }

  const issuer: Issuer = {
    url: "",
    clientId,
    clientSecret,
    spoil: {},
    asked,
    authorize: (address, subject) => {
      const params = new URL(address).searchParams
      return { code: issueCode(params, subject), state: params.get("state") ?? "" }
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  }

  const server = createServer(async (request, response) => {
    const at = new URL(request.url ?? "/", url)
    asked.set(at.pathname, (asked.get(at.pathname) ?? 0) + 1)
    const spoil = issuer.spoil
    if (at.pathname === "/.well-known/openid-configuration") {
      return json(response, 200, {
        issuer: spoil.discoveredIssuer ?? url,
        authorization_endpoint: `${url}/authorize`,
        token_endpoint: `${url}/token`,
        jwks_uri: `${url}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
      })
    }
    if (at.pathname === "/jwks") {
      return json(response, 200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" }] })
    }
    if (at.pathname === "/authorize" && request.method === "GET") {
      const hidden = [...at.searchParams]
        .map(([name, value]) => `<input type="hidden" name="${escaped(name)}" value="${escaped(value)}">`)
        .join("")
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      return response.end(
        page(
          `<h1>Test identity provider</h1><form method="post" action="/authorize">${hidden}` +
            `<label for="subject">Who are you</label> <input id="subject" name="subject"> ` +
            `<button name="answer" value="yes">Allow</button> <button name="answer" value="no">Deny</button></form>`,
        ),
      )
    }
    if (at.pathname === "/authorize" && request.method === "POST") {
      const params = new URLSearchParams(await readBody(request))
      const back = new URL(params.get("redirect_uri") ?? "")
      back.searchParams.set("state", params.get("state") ?? "")
      if (params.get("answer") === "yes") back.searchParams.set("code", issueCode(params, params.get("subject") ?? ""))
      else back.searchParams.set("error", "access_denied")
      response.writeHead(302, { location: back.href })
      return response.end()
    }
    if (at.pathname === "/token" && request.method === "POST") {
      if (spoil.tokenStatus !== undefined) return json(response, spoil.tokenStatus, { error: "server_error" })
      const expected = `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString("base64")}`
      if (request.headers.authorization !== expected) return json(response, 401, { error: "invalid_client" })
      const params = new URLSearchParams(await readBody(request))
      const code = params.get("code") ?? ""
      const grant = grants.get(code)
      grants.delete(code)
      const verifier = params.get("code_verifier") ?? ""
      if (
        grant === undefined ||
        params.get("grant_type") !== "authorization_code" ||
        params.get("redirect_uri") !== grant.redirectUri ||
        base64url(createHash("sha256").update(verifier).digest()) !== grant.challenge
      ) {
        return json(response, 400, { error: "invalid_grant" })
      }
      return json(response, 200, { access_token: "unused", token_type: "Bearer", id_token: idToken(grant, spoil) })
    }
    // Browsers ask for one; an empty answer keeps their console quiet.
    if (at.pathname === "/favicon.ico") return response.writeHead(204).end()
    response.writeHead(404).end()
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (typeof address !== "object" || address === null) throw new Error("no address")
  url = `http://127.0.0.1:${address.port}`
  Object.assign(issuer, { url })
  return issuer
}
