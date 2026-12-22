import { Schema } from "effect"

/**
 * A record that refuses keys its key schema refuses. A plain `Schema.Record` treats such keys as
 * excess and drops them while decoding, so a learner's file with a bad path would vanish
 * without a word.
 */
export const strictRecord = <Key extends Schema.Record.Key, Value extends Schema.Constraint>(key: Key, value: Value) =>
  Schema.Record(Schema.String, Schema.Unknown).pipe(
    Schema.check(Schema.isPropertyNames(key)),
    Schema.decodeTo(Schema.Record(key, value)),
  )
