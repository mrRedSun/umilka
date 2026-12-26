/** The server function of the page "What's new", which is the only one that loads it. */
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { GetChanges } from "./changes-contract.ts"
import { decodeInput, servePublic } from "./rpc.server.ts"
import { Release } from "./runtime.ts"

export const getChanges = createServerFn({ method: "POST" })
  .validator(decodeInput(GetChanges))
  .handler(servePublic(GetChanges, () => Release.use(({ changes }) => Effect.succeed(changes))))
