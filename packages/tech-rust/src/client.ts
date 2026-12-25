/**
 * Rust technology, browser facet. Imported only through apps/web/src/technologies.client.ts
 * (lazy chunk). Nothing runs at import time: the executor and its worker are created when the
 * page first asks for a runtime.
 */

import { serverCompiledWasi, type TechnologyClient } from "@workspace/runner"
import { canExecute, makeBrowserExecutor } from "@workspace/runner/browser"
import { Effect } from "effect"
import { rust } from "./index.ts"

export const rustClient: TechnologyClient = {
  id: rust.id,
  editorLanguage: () => import("@codemirror/lang-rust").then((m) => m.rust()),
  makeRuntime: (gateway) => {
    if (!canExecute()) return null
    const executor = Effect.runSync(
      makeBrowserExecutor(() => new Worker(new URL("@workspace/runner/worker", import.meta.url), { type: "module" })),
    )
    return serverCompiledWasi(rust, executor)(gateway)
  },
}
