/** The network an address belongs to. A home or a server has a whole IPv6 /64, so that counts as one client. */

/** The first four groups of an IPv6 address, or null when it is not one. */
const prefix64 = (address: string): string | null => {
  if (!/^[0-9a-f:]+$/.test(address)) return null
  const [head = "", tail, ...more] = address.split("::")
  const groups = (part: string) => (part === "" ? [] : part.split(":"))
  const [left, right] = [groups(head), groups(tail ?? "")]
  const missing = 8 - left.length - right.length
  if (more.length > 0 || (tail === undefined ? missing !== 0 : missing < 1)) return null
  const all = [...left, ...Array.from({ length: missing }, () => "0"), ...right]
  if (!all.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null
  return `${all
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":")}::/64`
}

const ipv4 = /^(?:::ffff:)?((\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3})$/

const normal = (address: string) => address.toLowerCase().replace(/%.*$/, "")

/** What the sign-in limit counts: one IPv4 address, or one IPv6 /64. */
export const limitedNetwork = (address: string): string => {
  const text = normal(address)
  return ipv4.exec(text)?.[1] ?? prefix64(text) ?? "unknown"
}

/** What the audit log keeps: the /24 or the /64, never the address. */
export const auditedNetwork = (address: string): string => {
  const text = normal(address)
  const three = ipv4.exec(text)?.[2]
  return three === undefined ? (prefix64(text) ?? "unknown") : `${three}.0/24`
}
