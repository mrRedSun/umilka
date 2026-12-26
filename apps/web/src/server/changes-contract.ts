/** Apart from the other contracts, for the page "What's new" alone. */
import { Schema } from "effect"
import { contract } from "./contracts.ts"

/** A version of umilka and what a learner could notice in it, in the words of the page. */
const Change = Schema.Struct({
  /** Its place in the address. */
  id: Schema.String,
  /** The version, and that it is the running one. */
  title: Schema.String,
  /** Its day. */
  about: Schema.String,
  entries: Schema.Array(Schema.String),
})
export type Change = typeof Change.Type

export const GetChanges = contract({
  name: "GetChanges",
  capability: "public",
  input: Schema.Struct({}),
  /** The newest first. */
  success: Schema.Array(Change),
  errors: Schema.Never,
})
