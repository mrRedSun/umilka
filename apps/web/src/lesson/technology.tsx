/**
 * Everything the browser needs to edit and run code in a course's language, loaded once per page
 * after hydration. Null until then: the server and the first paint show plain text and buttons
 * that wait.
 */
import type { Extension } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { createClientOnlyFn } from "@tanstack/react-start"
import type { Technology, TechnologyId } from "@workspace/domain"
import type { ExecutionRuntime } from "@workspace/runner"
import { createContext, type ReactNode, useContext, useEffect, useState } from "react"
import { loadTechnologyClient } from "../technologies.client.ts"
import { technologies } from "../technologies.ts"
import { gateway } from "./gateway.ts"

export interface TechnologyKit {
  readonly language: Extension
  /** Null in a browser that cannot run programs. The code can still be read and written there. */
  readonly runtime: ExecutionRuntime | null
  readonly editor: typeof import("../editor/editor.ts")
  readonly EditorView: typeof EditorView
}

const Kit = createContext<TechnologyKit | null>(null)
const Id = createContext<TechnologyId | null>(null)

const kits = new Map<TechnologyId, Promise<TechnologyKit>>()

/** Start removes the body on the server, so neither the editor nor the runtime is in its bundle. */
const loadKit = createClientOnlyFn(async (id: TechnologyId): Promise<TechnologyKit> => {
  const [client, editor, { EditorView }] = await Promise.all([
    loadTechnologyClient(id),
    import("../editor/editor.ts"),
    import("@codemirror/view"),
  ])
  return { language: await client.editorLanguage(), runtime: client.makeRuntime(gateway), editor, EditorView }
})

const load = (id: TechnologyId): Promise<TechnologyKit> => {
  const loading = kits.get(id) ?? loadKit(id)
  kits.set(id, loading)
  // A failed download is tried again on the next page view, not remembered.
  loading.catch(() => kits.delete(id))
  return loading
}

const Alert = ({ children }: { readonly children: ReactNode }) => (
  <p role="alert" className="on-failed px-4 py-3 text-center font-semibold">
    {children}
  </p>
)

export const TechnologyProvider = ({ id, children }: { readonly id: TechnologyId; readonly children: ReactNode }) => {
  const [kit, setKit] = useState<TechnologyKit | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    load(id).then(
      (loaded) => current && setKit(loaded),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [id])
  return (
    <Id value={id}>
      <Kit value={kit}>
        {failed && <Alert>The code editor did not load. Check your connection and reload the page.</Alert>}
        {kit !== null && kit.runtime === null && (
          <Alert>
            This browser cannot run code, so Run and Check are off. Use a current Firefox, Chrome, Edge or Safari. If it
            has a protected mode, such as Lockdown Mode on an iPhone or a Mac, turn that off for this site.
          </Alert>
        )}
        {children}
      </Kit>
    </Id>
  )
}

export const useTechnology = (): TechnologyKit | null => useContext(Kit)

/** What is pure about the course's technology, so the server has it too: words for outcomes, limits of files. */
export const usePureTechnology = (): Technology => {
  const id = useContext(Id)
  const technology = technologies.find((candidate) => candidate.id === id)
  if (technology === undefined) throw new Error(`the technology ${id} is not registered`)
  return technology
}
export const useHarness = (): Technology["harness"] => usePureTechnology().harness
