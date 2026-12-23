/** Vim for every editor on the page at once: its code, which is downloaded when it is first needed, and its help. */
import { createClientOnlyFn } from "@tanstack/react-start"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { Dialog } from "../components/ui/dialog.tsx"
import { EditorKeys } from "./editor-keys.tsx"
import { useVimSetting } from "./vim-setting.ts"

export type VimModule = typeof import("./vim.ts")

/** The only import of the Vim code, so it is a download of its own. */
const loadVim = createClientOnlyFn((): Promise<VimModule> => import("./vim.ts"))

/** Longer than a slow connection takes. After that the learner can at least use the standard keys. */
const patienceMs = 15_000

export interface VimMode {
  /** Null while Vim is off or not there yet. */
  readonly vim: VimModule | null
  /** True from the moment the editors know which keys they start with. */
  readonly settled: boolean
  readonly failed: boolean
  readonly retry: () => void
  /** What `:help` does. */
  readonly help: () => void
  /** For the one toolbar on the page that says so when something went wrong. */
  readonly claimVoice: (id: string) => () => void
  readonly voice: string | null
}

const Context = createContext<VimMode | null>(null)

export const VimModeProvider = ({ stored, children }: { readonly stored: boolean; readonly children: ReactNode }) => {
  const { wanted } = useVimSetting(stored)
  const [loaded, setLoaded] = useState<VimModule | null>(null)
  const [settled, setSettled] = useState(!wanted)
  const [failed, setFailed] = useState(false)
  const [helping, setHelping] = useState(false)
  const [voices, setVoices] = useState<ReadonlyArray<string>>([])

  const load = useCallback(() => {
    setFailed(false)
    const tooLate = new Promise<never>((_, reject) => setTimeout(reject, patienceMs))
    Promise.race([loadVim(), tooLate])
      .then(setLoaded, () => setFailed(true))
      .finally(() => setSettled(true))
  }, [])
  useEffect(() => {
    if (wanted && loaded === null) load()
  }, [wanted, loaded, load])

  const claimVoice = useCallback((id: string) => {
    setVoices((before) => [...before, id])
    return () => setVoices((before) => before.filter((each) => each !== id))
  }, [])

  const value = useMemo(
    () => ({
      ...{ vim: wanted ? loaded : null, settled, failed: wanted && failed && loaded === null, retry: load },
      ...{ help: () => setHelping(true), claimVoice, voice: voices[0] ?? null },
    }),
    [wanted, loaded, settled, failed, load, claimVoice, voices],
  )
  return (
    <Context value={value}>
      {children}
      <Dialog open={helping} title="Keys in Vim mode" onClose={() => setHelping(false)}>
        <EditorKeys vim />
      </Dialog>
    </Context>
  )
}

export const useVimMode = (): VimMode => {
  const mode = useContext(Context)
  if (mode === null) throw new Error("an editor is outside VimModeProvider")
  return mode
}
