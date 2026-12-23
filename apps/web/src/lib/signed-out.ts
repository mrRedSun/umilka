/** Whether the last call that needed a session found none: it ended, or somebody else signed in here. */
import { useSyncExternalStore } from "react"

let signedOut = false
const listeners = new Set<() => void>()

/** On the server this would be shared between visitors, so there it does nothing. */
export const setSignedOut = (value: boolean): void => {
  if (typeof window === "undefined" || signedOut === value) return
  signedOut = value
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useSignedOut = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => signedOut,
    () => false,
  )
