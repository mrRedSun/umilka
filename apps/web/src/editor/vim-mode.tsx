/**
 * Whether the learner wants Vim, for every editor on the page at once, and the code for it. The
 * setting is the learner's and follows them; the code is downloaded when it is first needed.
 */
import { createClientOnlyFn } from "@tanstack/react-start"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { call } from "../server/call.ts"
import { SaveEditorSettings } from "../server/contracts.ts"
import { saveEditorSettings } from "../server/functions.ts"

export type VimModule = typeof import("./vim.ts")

/** The only import of the Vim code, so it is a download of its own. */
const loadVim = createClientOnlyFn((): Promise<VimModule> => import("./vim.ts"))

/** Longer than a slow connection takes. After that the learner can at least use the standard keys. */
const patienceMs = 15_000

export interface VimMode {
  /** The setting. What the editors do also needs `vim`. */
  readonly wanted: boolean
  /** Null while Vim is off or not there yet. */
  readonly vim: VimModule | null
  /** True from the moment the editors know which keys they start with. */
  readonly settled: boolean
  readonly failed: boolean
  /** The server did not take the setting. It holds until the page is left. */
  readonly unsaved: boolean
  readonly toggle: () => void
  readonly retry: () => void
  /** For the one switch on the page that says so when something went wrong. */
  readonly claimVoice: (id: string) => () => void
  readonly voice: string | null
}

const Context = createContext<VimMode | null>(null)

/** What the learner chose since the page was loaded: newer than any data from before. Browser only. */
let chosen: boolean | null = null
/** One at a time, so the last choice is the one that stays. */
let saving: Promise<unknown> = Promise.resolve()

export const VimModeProvider = ({ stored, children }: { readonly stored: boolean; readonly children: ReactNode }) => {
  const [wanted, setWanted] = useState(() => chosen ?? stored)
  const [loaded, setLoaded] = useState<VimModule | null>(null)
  const [settled, setSettled] = useState(!wanted)
  const [failed, setFailed] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [voices, setVoices] = useState<ReadonlyArray<string>>([])

  const load = useCallback(() => {
    setFailed(false)
    const tooLate = new Promise<never>((_, reject) => setTimeout(reject, patienceMs))
    Promise.race([loadVim(), tooLate])
      .then(setLoaded, () => setFailed(true))
      .finally(() => setSettled(true))
  }, [])
  const started = useRef(false)
  useEffect(() => {
    if (!wanted || started.current) return
    started.current = true
    load()
  }, [wanted, load])

  const toggle = useCallback(() => {
    const vimMode = !wanted
    chosen = vimMode
    setWanted(vimMode)
    // Off is a way to put a failed download aside, and on to try again.
    if (failed) {
      setFailed(false)
      started.current = false
    }
    saving = saving
      .then(() => call(saveEditorSettings, SaveEditorSettings, { vimMode }))
      .then((result) => setUnsaved(!result.ok))
  }, [wanted, failed])

  const claimVoice = useCallback((id: string) => {
    setVoices((before) => [...before, id])
    return () => setVoices((before) => before.filter((each) => each !== id))
  }, [])

  const value = useMemo(
    () => ({
      ...{ wanted, vim: wanted ? loaded : null, settled, failed: wanted && failed, unsaved },
      ...{ toggle, retry: load, claimVoice, voice: voices[0] ?? null },
    }),
    [wanted, loaded, settled, failed, unsaved, toggle, load, claimVoice, voices],
  )
  return <Context value={value}>{children}</Context>
}

export const useVimMode = (): VimMode => {
  const mode = useContext(Context)
  if (mode === null) throw new Error("an editor is outside VimModeProvider")
  return mode
}
