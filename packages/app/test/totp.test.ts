import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Option, Redacted } from "effect"
import { Mac, SecureRandom } from "effect/crypto"
import { base32, otpauthUri, totpCode, totpStepAt, totpStepOf } from "../src/index.ts"

const MacLive = Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))
const key = new TextEncoder().encode("12345678901234567890")

describe("TOTP", () => {
  // RFC 6238, appendix B, SHA-1. It prints eight digits; six are the last six of them.
  it.effect.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ] as const)("at %d s is %s", ([seconds, code]) =>
    Effect.gen(function* () {
      expect(yield* totpCode(key, totpStepAt(seconds * 1000))).toBe(code.slice(-6))
    }).pipe(Effect.provide(MacLive)),
  )

  // RFC 4226, appendix D: the same codes counted instead of timed.
  it.effect("counts like HOTP", () =>
    Effect.gen(function* () {
      const codes = yield* Effect.forEach([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], (step) => totpCode(key, step))
      expect(codes).toEqual("755224 287082 359152 969429 338314 254676 287922 162583 399871 520489".split(" "))
    }).pipe(Effect.provide(MacLive)),
  )

  it.effect("finds the step of a code, one either side of now", () =>
    Effect.gen(function* () {
      const now = 1_700_000_000_000
      const at = totpStepAt(now)
      const find = (typed: string) => totpStepOf(Redacted.make(key), typed, now)
      for (const step of [at - 1, at, at + 1])
        expect(yield* find(yield* totpCode(key, step))).toEqual(Option.some(step))
      for (const step of [-20, -10, -3, -2, 2, 3, 10, 20].map((away) => at + away))
        expect(yield* find(yield* totpCode(key, step))).toEqual(Option.none())
      const code = yield* totpCode(key, at)
      expect(yield* find(` ${code.slice(0, 3)} ${code.slice(3)} `)).toEqual(Option.some(at))
      for (const wrong of ["", code.slice(1), `${code}0`, `0${code}`, "abcdef", "١٢٣٤٥٦"]) {
        expect(yield* find(wrong)).toEqual(Option.none())
      }
    }).pipe(Effect.provide(MacLive)),
  )

  it("writes base 32 as RFC 4648 does, without padding", () => {
    const encoded = ["", "f", "fo", "foo", "foob", "fooba", "foobar"].map((text) =>
      base32(new TextEncoder().encode(text)),
    )
    expect(encoded).toEqual(["", "MY", "MZXQ", "MZXW6", "MZXW6YQ", "MZXW6YTB", "MZXW6YTBOI"])
  })

  it("makes a URI an authenticator reads back", () => {
    const uri = new URL(otpauthUri("my site", "ada", key))
    expect([uri.protocol, uri.host, uri.pathname]).toEqual(["otpauth:", "totp", "/my%20site:ada"])
    expect(Object.fromEntries(uri.searchParams)).toEqual({ secret: base32(key), issuer: "my site" })
  })
})
