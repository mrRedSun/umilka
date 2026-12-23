/**
 * Whose request it is. X-Forwarded-For is a claim by whoever sent it, so it counts only as far as
 * proxies we were told to trust have written it.
 */
import { type BlockList, isIP } from "node:net"

export interface TrustedProxies {
  readonly list: BlockList
  /** At most this many proxies between a browser and the app. */
  readonly hops: number
}

const plain = (address: string): string => address.trim().replace(/^::ffff:(?=\d+\.)/i, "")

const trusts = (list: BlockList, address: string): boolean => {
  const version = isIP(address)
  return version !== 0 && list.check(address, version === 4 ? "ipv4" : "ipv6")
}

/**
 * Starting at the socket, each trusted proxy says who came to it: the last entry it added. The
 * first address that is not a trusted proxy is the client.
 */
export const clientAddress = (socket: string, forwarded: string | null, { list, hops }: TrustedProxies): string => {
  let address = plain(socket)
  const said = forwarded === null ? [] : forwarded.split(",").map(plain)
  for (let hop = 0; hop < hops && trusts(list, address); hop++) {
    const before = said.pop()
    if (before === undefined || isIP(before) === 0) break
    address = before
  }
  return address
}

const clients = new WeakMap<Request, string>()

export const rememberClient = (request: Request, address: string): void => {
  clients.set(request, address)
}
export const clientOf = (request: Request): string => clients.get(request) ?? "unknown"
