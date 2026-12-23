/** What a person may call themselves and which passwords we take. Checked in the form and again on the server. */
import { Option, Schema } from "effect"

/** Lower case, so two names never differ in case alone. */
export const Username = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]{1,31}$/)),
  Schema.brand("Username"),
)
export type Username = typeof Username.Type

const decodeUsername = Schema.decodeUnknownOption(Username)

/** The name as somebody typed it. None when no account can have it. */
export const parseUsername = (typed: string): Option.Option<Username> =>
  // Longer than any name could be, spaces included: not worth trimming.
  typed.length > 128 ? Option.none() : decodeUsername(typed.trim().toLowerCase())

/** Any script. No control characters, and none of those that turn the direction of the text around it. */
export const DisplayName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?!\s)[^\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]{1,64}(?<!\s)$/u)),
  Schema.brand("DisplayName"),
)
export type DisplayName = typeof DisplayName.Type

export const passwordLength = { min: 10, max: 256 } as const

/** A password somebody chooses. Length is the whole rule: other rules make people choose worse ones. */
export const NewPassword = Schema.String.pipe(
  Schema.check(Schema.isMinLength(passwordLength.min), Schema.isMaxLength(passwordLength.max)),
)
