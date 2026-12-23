/** The parts of accounts that are the transport's: whose address, which cookie, and where to go next. */
import { BlockList } from "node:net"
import { Redacted } from "effect"
import { describe, expect, it } from "vitest"
import { returnPath } from "../src/lib/return-path.ts"
import { clientAddress } from "../src/server/client-address.ts"
import { noSessionCookie, sessionCookie } from "../src/server/session-cookie.ts"

describe("the client's address", () => {
  const list = new BlockList()
  list.addSubnet("10.0.0.0", 8, "ipv4")
  list.addAddress("fd00::1", "ipv6")
  const from = (socket: string, forwarded: string | null, hops = 1) => clientAddress(socket, forwarded, { list, hops })

  it.each([
    ["a direct visitor", "203.0.113.9", null, 1, "203.0.113.9"],
    ["a direct visitor who claims to be another", "203.0.113.9", "198.51.100.1", 8, "203.0.113.9"],
    ["behind the proxy", "10.0.0.1", "203.0.113.9", 1, "203.0.113.9"],
    ["behind the proxy, over IPv6", "fd00::1", "2001:db8::5", 1, "2001:db8::5"],
    ["behind the proxy, as a mapped address", "::ffff:10.0.0.1", "203.0.113.9", 1, "203.0.113.9"],
    ["behind the proxy, with a claim before it", "10.0.0.1", "1.1.1.1, 203.0.113.9", 1, "203.0.113.9"],
    ["with a claim, more hops allowed than there are", "10.0.0.1", "1.1.1.1, 203.0.113.9", 8, "203.0.113.9"],
    ["behind two proxies", "10.0.0.1", "203.0.113.9, 10.0.0.2", 2, "203.0.113.9"],
    ["behind two proxies, one allowed", "10.0.0.1", "203.0.113.9, 10.0.0.2", 1, "10.0.0.2"],
    ["a proxy that says nothing", "10.0.0.1", null, 1, "10.0.0.1"],
    ["a proxy that says nonsense", "10.0.0.1", "unknown", 1, "10.0.0.1"],
    ["a proxy that says nothing last", "10.0.0.1", "203.0.113.9,", 1, "10.0.0.1"],
  ] as const)("%s", (_name, socket, forwarded, hops, address) => {
    expect(from(socket, forwarded, hops)).toBe(address)
  })
})

describe("the session cookie", () => {
  it("has every attribute browsers check, and no domain", () => {
    const cookie = sessionCookie({ token: Redacted.make("token"), expiresAt: 61_500 }, 1_000)
    expect(cookie).toBe("__Host-umilka_session=token; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=60")
    expect(noSessionCookie).toBe("__Host-umilka_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0")
  })
})

describe("where a visitor goes after signing in", () => {
  it.each([
    ["/", "/"],
    ["/credits", "/credits"],
    ["/learn/rust/hello?step=one", "/learn/rust/hello?step=one"],
    ["/learn/rust/hello?step=one#part", "/learn/rust/hello?step=one"],
    ["/a/../credits", "/credits"],
    ["/x?to=//evil.example", "/x?to=//evil.example"],
  ])("%s is a page here", (asked, path) => {
    expect(returnPath(asked)).toBe(path)
  })

  it.each([
    ...["https://evil.example", "//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example"],
    ...["/\t/evil.example", "/\n/evil.example", "\t//evil.example", " //evil.example", "/.//evil.example"],
    ...["/..//evil.example", "/a/..//evil.example", "/./\\evil.example", "/%2e//evil.example"],
    ...["javascript:alert(1)", "data:text/html,x", "evil.example", "", "http:/evil.example", "http:evil.example"],
    ...["/sign-in", "/sign-in?to=/", "/setup", "/invite", "/reset", "/api/artifacts/x", "/_serverFn/x"],
    ...[`/${"x".repeat(1_000)}`, undefined, null, 7, ["/credits"], { toString: () => "/credits" }],
  ])("%j is not", (asked) => {
    expect(returnPath(asked)).toBe("/")
  })
})
