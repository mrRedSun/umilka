/** The adapter against an issuer that is right, and against every way it can be wrong. */
import { randomBytes } from "node:crypto"
import { IdentityProvider, type SignOnProof } from "@workspace/app"
import { Effect, Layer, Logger, ManagedRuntime, Redacted } from "effect"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { IdentityProviderOidc } from "../src/index.ts"
import { client, type Issuer, startIssuer } from "./issuer.ts"

const redirectUri = new URL("https://learn.example.org/api/oidc/callback")
const random = () => randomBytes(32).toString("base64url")
const makeProof = (): SignOnProof => ({ state: random(), nonce: random(), verifier: Redacted.make(random()) })

let issuer: Issuer
const logged: Array<string> = []
const Capture = Logger.layer([Logger.make((entry) => logged.push(Logger.formatJson.log(entry)))])
const appFor = (options: { readonly url?: string; readonly secret?: string } = {}) =>
  ManagedRuntime.make(
    IdentityProviderOidc({
      issuer: new URL(options.url ?? issuer.url),
      clientId: client.id,
      clientSecret: Redacted.make(options.secret ?? client.secret),
      redirectUri,
    }).pipe(Layer.provideMerge(Capture)),
  )
let app: ReturnType<typeof appFor>

beforeAll(async () => {
  issuer = await startIssuer()
  app = appFor()
})
afterAll(() => issuer.stop())
afterEach(() => {
  issuer.behave()
  vi.useRealTimers()
  // Whatever happened, no code, token or secret was written down.
  expect(logged.splice(0).join()).not.toMatch(/eyJ|code=|a secret/)
})

/** The browser's part: there and back. */
const visit = async (proof: SignOnProof, to = app) => {
  const url = await to.runPromise(IdentityProvider.use((p) => p.begin(proof)))
  const { headers } = await fetch(url, { redirect: "manual" })
  return new URL(headers.get("location") ?? "").search
}
const finish = (query: string, proof: SignOnProof, to = app) =>
  to.runPromise(
    IdentityProvider.use((p) => p.finish(Redacted.make(query), proof)).pipe(
      Effect.match({
        onSuccess: ({ subject }) => subject,
        onFailure: (error) => (error._tag === "SignOnRefused" && error.cancelled ? "cancelled" : error._tag),
      }),
    ),
  )
const signOn = async () => {
  const proof = makeProof()
  return finish(await visit(proof), proof)
}

describe("a sign-on that is right", () => {
  it("asks for no more than who it is, with state, nonce and PKCE", async () => {
    const proof = makeProof()
    expect(await finish(await visit(proof), proof)).toBe("person-1")
    expect(Object.fromEntries(issuer.lastRequest())).toEqual({
      ...{ client_id: client.id, response_type: "code", scope: "openid", redirect_uri: redirectUri.href },
      ...{ state: proof.state, nonce: proof.nonce, code_challenge_method: "S256" },
      code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    })
    expect(issuer.lastRequest().get("code_challenge")).not.toBe(Redacted.value(proof.verifier))
  })

  it("names the identity by the configured issuer", async () => {
    const proof = makeProof()
    const query = await visit(proof)
    expect(await app.runPromise(IdentityProvider.use((p) => p.finish(Redacted.make(query), proof)))).toEqual({
      provider: `${issuer.url}/`,
      subject: "person-1",
    })
  })

  it("goes on after the issuer changed its keys", async () => {
    expect(await signOn()).toBe("person-1")
    issuer.rotate()
    // The first may find only the old key. It is never let in wrongly, and the next one asks for the keys again.
    expect(["person-1", "SignOnRefused"]).toContain(await signOn())
    expect(await signOn()).toBe("person-1")
    // After a while the library looks by itself.
    issuer.rotate()
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 })
    expect(await signOn()).toBe("person-1")
  })
})

describe("is refused", () => {
  const now = () => Math.floor(Date.now() / 1_000)
  const [header, unsigned] = ["eyJhbGciOiJub25lIn0", (idToken: string) => idToken.split(".")[1]]

  it.each([
    ["a nonce of another visit", () => ({ claims: { nonce: random() } })],
    ["no nonce", () => ({ claims: { nonce: undefined } })],
    ["another audience", () => ({ claims: { aud: "another-app" } })],
    ["several audiences, for another party", () => ({ claims: { aud: [client.id, "x"], azp: "x" } })],
    ["another issuer", () => ({ claims: { iss: "https://evil.example" } })],
    ["an expired token", () => ({ claims: { iat: now() - 600, exp: now() - 300 } })],
    ["a token without an end", () => ({ claims: { exp: undefined } })],
    ["no subject", () => ({ claims: { sub: undefined } })],
    ["a signature by somebody else", () => ({ forged: true })],
    [
      "a changed signature",
      () => ({ token: (t: string) => t.replace(/\.[^.]+$/, `.${randomBytes(64).toString("base64url")}`) }),
    ],
    ["no signature", () => ({ token: (t: string) => `${header}.${unsigned(t)}.` })],
    [
      "claims changed after signing",
      () => ({
        token: (t: string) => {
          const [h = "", c = "", s = ""] = t.split(".")
          const claims = { ...JSON.parse(Buffer.from(c, "base64url").toString()), sub: "person-2" }
          return `${h}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${s}`
        },
      }),
    ],
  ])("%s", async (_name, wrong) => {
    Object.assign(issuer.knobs, wrong())
    expect(await signOn()).toBe("SignOnRefused")
    issuer.behave()
    expect(await signOn()).toBe("person-1")
  })

  it("a state of another visit, before anything is sent to the issuer", async () => {
    const proof = makeProof()
    const query = await visit(proof)
    issuer.asked.splice(0)
    expect(await finish(query, { ...proof, state: random() })).toBe("SignOnRefused")
    expect(issuer.asked).toEqual([])
  })

  it("a code used before, and one with another visit's verifier", async () => {
    const proof = makeProof()
    const query = await visit(proof)
    expect(await finish(query, proof)).toBe("person-1")
    expect(await finish(query, proof)).toBe("SignOnRefused")
    const again = await visit(proof)
    expect(await finish(again, { ...proof, verifier: Redacted.make(random()) })).toBe("SignOnRefused")
  })

  it("an answer said to be from another issuer", async () => {
    const proof = makeProof()
    const query = await visit(proof)
    expect(await finish(`${query}&iss=https://evil.example`, proof)).toBe("SignOnRefused")
  })

  it("somebody who says no, by its own name", async () => {
    issuer.knobs.declines = true
    expect(await signOn()).toBe("cancelled")
  })
})

describe("trouble with the issuer is told apart", () => {
  it("when it is down at the start and at the end, and it works once it is back", async () => {
    const own = await startIssuer()
    const port = Number(new URL(own.url).port)
    const other = appFor({ url: own.url })
    const begun = (proof: SignOnProof) => other.runPromise(Effect.flip(IdentityProvider.use((p) => p.begin(proof))))
    const proof = makeProof()
    const query = await visit(proof, other)
    await own.stop()
    expect(await finish(query, proof, other)).toBe("SignOnUnavailable")
    expect(await begun(proof)).toMatchObject({ _tag: "SignOnUnavailable" })
    const back = await startIssuer(port)
    const next = makeProof()
    expect(await finish(await visit(next, other), next, other)).toBe("person-1")
    await back.stop()
  })

  it("when it answers with errors", async () => {
    const proof = makeProof()
    const query = await visit(proof)
    issuer.knobs.broken = true
    expect(await finish(query, proof)).toBe("SignOnUnavailable")
  })

  it("when it does not know this app", async () => {
    const other = appFor({ secret: "wrong" })
    const proof = makeProof()
    expect(await finish(await visit(proof, other), proof, other)).toBe("SignOnUnavailable")
    expect(logged.join()).toContain("invalid_client")
  })

  it("when it says it is somebody else", async () => {
    const other = appFor({ url: issuer.url.replace("127.0.0.1", "localhost") })
    const answer = other.runPromise(Effect.flip(IdentityProvider.use((p) => p.begin(makeProof()))))
    expect(await answer).toMatchObject({ _tag: "SignOnUnavailable" })
  })

  it("when it does not answer", { timeout: 15_000 }, async () => {
    const proof = makeProof()
    const query = await visit(proof)
    issuer.knobs.silent = true
    expect(await finish(query, proof)).toBe("SignOnUnavailable")
  })

  it("asks it about itself once for several visitors", async () => {
    const other = appFor()
    issuer.asked.splice(0)
    await Promise.all([1, 2, 3].map(() => other.runPromise(IdentityProvider.use((p) => p.begin(makeProof())))))
    expect(issuer.asked).toEqual(["GET /.well-known/openid-configuration"])
  })
})
