/**
 * What the service and the dev jail's container say to each other, over a Unix socket that only
 * their two users can open. There is no token: the jail holds nothing worth one, and giving it one
 * would put a secret where the compiler can read it.
 */
import { CompileJob, SandboxFault } from "@workspace/compiler-protocol"
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { JailExit } from "./jail.ts"

export const JailApi = HttpApi.make("dev-jail").add(
  HttpApiGroup.make("jail")
    .add(HttpApiEndpoint.post("run", "/run", { payload: CompileJob, success: JailExit, error: SandboxFault }))
    .add(HttpApiEndpoint.get("ready", "/ready", { success: Schema.Void })),
)
