import type { Digest } from "./ids.ts"

/**
 * Deterministic SHA-256 of canonical JSON (sorted keys, no whitespace, UTF-8). Pure TS so the
 * same digest is computed in the content CLI, on the server, and in tests. Used for change
 * detection of completion-relevant content (not for secrecy), and for compile cache keys.
 */
export const contentDigest = (value: unknown): Digest => {
  // TODO: canonicalize -> TextEncoder -> pure SHA-256 (no node:crypto in domain) -> hex
  throw new Error("not implemented")
}
