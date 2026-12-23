/** What runs the cryptography the application asks for: Node's own OpenSSL, argon2id included. */
// Deep import on purpose: the package index re-exports NodeRedis, which needs the optional
// redis peer we do not install (pnpm-workspace.yaml packageExtensions).
import * as NodeCrypto from "@effect/platform-node/NodeCrypto"
import { Layer } from "effect"
import { Kdf, Password } from "effect/crypto"

/** Secure randomness for ids and tickets. */
export const SecureRandomLive = NodeCrypto.layerSecureRandom

/** Randomness and digests for tokens, HMAC for TOTP, and sealing for its secrets. */
export const AccountCryptoLive = Layer.mergeAll(
  NodeCrypto.layerSecureRandom,
  NodeCrypto.layerDigest,
  NodeCrypto.layerMac,
  NodeCrypto.layerAead,
)

/** RFC 9106's memory and passes for a server without much memory, on one lane: about 0.2 s of one CPU. */
export const passwordAlgorithm = Kdf.argon2id({ memory: 64 * 1024, passes: 3, parallelism: 1 })

export const KdfLive = NodeCrypto.layerKdf
/** Checks the signatures of ID tokens. */
export const SignatureLive = NodeCrypto.layerSignature
export const PasswordsLive = Password.layer({ algorithm: passwordAlgorithm }).pipe(
  Layer.provide([KdfLive, SecureRandomLive]),
)
