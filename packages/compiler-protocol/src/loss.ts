/** When a request ended because nobody was left to answer it. The app asks this of a worker, and a worker of its jail. */
import { HttpClientError } from "effect/http"

/** Node's name for what happened to a connection, such as ECONNREFUSED. The message would have the address in it. */
const codeOf = (cause: unknown): string | null =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" ? cause.code : null

/**
 * How a request ended without an answer: there was no connection, it broke, also in the middle of an
 * answer, or the status is one that a server gives while it stops (ours is an empty 503) or a proxy with
 * nobody behind it. Null for everything that the other side did say.
 */
export const lossOf = (error: unknown): string | null => {
  if (!HttpClientError.isHttpClientError(error)) return null
  const { reason } = error
  if (reason._tag === "TransportError") return codeOf(reason.cause) ?? reason._tag
  const status = error.response?.status ?? 0
  return codeOf(reason.cause) ?? ([502, 503, 504].includes(status) ? `status ${status}` : null)
}
