/**
 * The production jail's process, started by jail-init as the unprivileged compile user. It does not
 * open its socket unless nsjail isolates here and now, and its health is that same test again.
 */
import { runService } from "./http.ts"
import { serveJail } from "./jail-host.ts"
import { nsjailHost } from "./nsjail.ts"
import { selfTest } from "./self-test.ts"

const host = nsjailHost("/job")

runService(serveJail("nsjail", host, selfTest(host)))
