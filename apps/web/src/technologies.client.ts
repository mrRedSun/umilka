/**
 * Technology registry (browser facet), lazily loaded per course page so CodeMirror language
 * packs and runtimes are code-split. `registries.test.ts` asserts this map and technologies.ts
 * list exactly the same ids (ids are branded strings, so tsc alone cannot check it).
 */

import type { TechnologyId } from "@workspace/domain"
import type { TechnologyClient } from "@workspace/runner"

const technologyClients: Readonly<Record<string, () => Promise<TechnologyClient>>> = {
  rust: () => import("@workspace/tech-rust/client").then((m) => m.rustClient),
}

export const loadTechnologyClient = (id: TechnologyId): Promise<TechnologyClient> => {
  const load = technologyClients[id]
  return load === undefined ? Promise.reject(new Error(`no client facet for ${id}`)) : load()
}
