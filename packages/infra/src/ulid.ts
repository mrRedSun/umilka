import { UserId } from "@workspace/domain"

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/** 48 bits of time, then 80 random bits, in Crockford base 32. */
export const ulid = (now: number, random: Uint8Array): UserId => {
  let value = BigInt(now)
  for (const byte of random.subarray(0, 10)) value = (value << 8n) | BigInt(byte)
  let text = ""
  for (let i = 0; i < 26; i++) {
    text = `${alphabet[Number(value & 31n)]}${text}`
    value >>= 5n
  }
  return UserId.make(text)
}
