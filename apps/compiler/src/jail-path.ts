/** The jail's paths on its socket. Apart from jail-api.ts, so the health check bundles no Effect. */
import type { SandboxHealth } from "@workspace/compiler-protocol"

/**
 * The kind is part of every path. A service that wants nsjail gets no answer from a dev jail, so it
 * cannot use one by mistake, and its health reply cannot name a jail that is not there.
 */
export const jailPath = (kind: SandboxHealth["jail"], name: "run" | "ready") => `/${kind}/${name}` as const
