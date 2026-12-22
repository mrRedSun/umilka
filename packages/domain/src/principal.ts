/**
 * Principal: who is acting. Opaque to transports (no secrets, no session token, no hash):
 * accessors only. Constructed exclusively by the app's Auth service after session lookup.
 */
import type { UserId } from "./ids.ts"

export type Role = "admin" | "user"
export type SessionMethod = "password" | "oidc"

export class Principal {
  readonly #userId: UserId
  readonly #username: string
  readonly #displayName: string
  readonly #role: Role
  readonly #method: SessionMethod

  /** @internal Only Auth.resolveSession calls this. */
  constructor(fields: { userId: UserId; username: string; displayName: string; role: Role; method: SessionMethod }) {
    this.#userId = fields.userId
    this.#username = fields.username
    this.#displayName = fields.displayName
    this.#role = fields.role
    this.#method = fields.method
  }

  get userId(): UserId {
    return this.#userId
  }
  get username(): string {
    return this.#username
  }
  get displayName(): string {
    return this.#displayName
  }
  get method(): SessionMethod {
    return this.#method
  }

  /** redrop's CanAdmin: admin role AND (not requireSso OR session came from a real SSO sign-in). */
  canAdmin(requireSso: boolean): boolean {
    return this.#role === "admin" && (!requireSso || this.#method === "oidc")
  }

  /** What SSR may embed in the page for the header (display only). */
  toPublic(): { readonly username: string; readonly displayName: string; readonly isAdminRole: boolean } {
    return { username: this.#username, displayName: this.#displayName, isAdminRole: this.#role === "admin" }
  }
}
