/**
 * Whether the learner wants Vim. The setting is the learner's and follows them. A change holds at once
 * in every page this browser has open, whether or not the server took it.
 */
import { useCallback, useSyncExternalStore } from "react"
import { page } from "../lib/visitor.ts"
import { call } from "../server/call.ts"
import { SaveEditorSettings } from "../server/contracts.ts"
import { saveEditorSettings } from "../server/functions.ts"

interface Changed {
  /** What the learner chose since the page was loaded: newer than any data from before. */
  readonly wanted: boolean | null
  /** The server did not take the last choice. */
  readonly unsaved: boolean
}
const nothing: Changed = { wanted: null, unsaved: false }

// Written in the browser only.
let changed = nothing
let otherPages: BroadcastChannel | null = null
/** One at a time, so the last choice is the one that stays. */
let saving: Promise<unknown> = Promise.resolve()
const listeners = new Set<() => void>()

const change = (next: Changed) => {
  changed = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  if (otherPages === null) {
    // A page that was made for another learner has another name for it.
    otherPages = new BroadcastChannel(`vim ${page.learner}`)
    otherPages.onmessage = ({ data }) => {
      if (typeof data === "boolean") change({ wanted: data, unsaved: false })
    }
  }
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const save = (wanted: boolean) => {
  change({ wanted, unsaved: false })
  otherPages?.postMessage(wanted)
  saving = saving
    .then(() => call(saveEditorSettings, SaveEditorSettings, { vimMode: wanted }))
    .then(({ ok }) => {
      if (changed.wanted === wanted) change({ wanted, unsaved: !ok })
    })
}

export const useVimSetting = (stored: boolean) => {
  const { wanted, unsaved } = useSyncExternalStore(
    subscribe,
    useCallback(() => changed, []),
    useCallback(() => nothing, []),
  )
  return { wanted: wanted ?? stored, unsaved, save }
}
