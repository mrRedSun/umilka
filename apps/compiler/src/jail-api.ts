/**
 * What the service and the jail's container say to each other, over a Unix socket that only their
 * two users can open. There is no token: the jail holds nothing worth one, and giving it one would
 * put a secret where the compiler can read it.
 */
import { CompileJob, SandboxFault, type SandboxHealth } from "@workspace/compiler-protocol"
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { JailExit } from "./jail.ts"
import { jailPath } from "./jail-path.ts"

export const jailApi = (kind: SandboxHealth["jail"]) =>
  HttpApi.make("jail").add(
    HttpApiGroup.make("jail")
      .add(
        HttpApiEndpoint.post("run", jailPath(kind, "run"), {
          payload: CompileJob,
          success: JailExit,
          error: SandboxFault,
        }),
      )
      .add(HttpApiEndpoint.get("ready", jailPath(kind, "ready"), { success: Schema.Void, error: SandboxFault })),
  )
