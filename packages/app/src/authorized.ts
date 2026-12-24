/**
 * Authorized<C>: proof that, during THIS call, after the request body was decoded, the session
 * was looked up again, the account was active, and the role admitted capability C.
 *
 * Application services take Authorized<C> instead of a Principal, so a transport cannot call a
 * service without going through Auth.authorize, and cannot pass a principal resolved earlier
 * (in a loader, before a long compile) as if it were fresh. Only auth.ts constructs one: the
 * package entry exports Authorized as a type only, and package `exports` block deep imports.
 */
import type { Principal, UserId } from "@workspace/domain"

/**
 * learn    read courses and lessons, record evidence, save drafts
 * compile  Run and Check (compile requests, artifact downloads)
 * account  own password, TOTP, linked identities
 * admin    invites, reset links, disabling users, roles (role admin AND, when required, an SSO session)
 */
export type Capability = "learn" | "compile" | "account" | "admin"

export class Authorized<C extends Capability> {
  readonly #principal: Principal
  readonly #capability: C
  readonly #at: number

  private constructor(principal: Principal, capability: C, at: number) {
    this.#principal = principal
    this.#capability = capability
    this.#at = at
  }

  get principal(): Principal {
    return this.#principal
  }
  get userId(): UserId {
    return this.#principal.userId
  }
  get capability(): C {
    return this.#capability
  }
  /** When the session was rechecked (epoch ms). */
  get at(): number {
    return this.#at
  }

  /** @internal Auth only. */
  static grant<C extends Capability>(principal: Principal, capability: C, at: number): Authorized<C> {
    return new Authorized(principal, capability, at)
  }
}
