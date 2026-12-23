import { describe, expect, it } from "vitest"
import { auditedNetwork, limitedNetwork } from "../src/index.ts"

describe("networks", () => {
  it.each([
    ["192.0.2.7", "192.0.2.7", "192.0.2.0/24"],
    ["::ffff:192.0.2.7", "192.0.2.7", "192.0.2.0/24"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2::9", "2001:db8:1:2::/64", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64", "2001:db8:1:2::/64"],
    ["2001:db8::9", "2001:db8:0:0::/64", "2001:db8:0:0::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64", "fe80:0:0:0::/64"],
    ["::1", "0:0:0:0::/64", "0:0:0:0::/64"],
    ["::", "0:0:0:0::/64", "0:0:0:0::/64"],
  ])("%s counts as %s and is kept as %s", (address, limited, audited) => {
    expect([limitedNetwork(address), auditedNetwork(address)]).toEqual([limited, audited])
  })

  it.each(["", "nonsense", "1.2.3", "2001:db8:::1", "1:2:3:4:5:6:7:8:9", "1::2::3", "12345::1", "x".repeat(10_000)])(
    "%s is nobody in particular",
    (address) => {
      expect([limitedNetwork(address), auditedNetwork(address)]).toEqual(["unknown", "unknown"])
    },
  )
})
