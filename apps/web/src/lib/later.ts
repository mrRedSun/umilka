/** A part of the page that is downloaded when somebody first needs it. */
import { useCallback, useEffect, useState } from "react"

/** Loads it once. A download that failed is tried again the next time somebody asks. */
export const later = <A>(load: () => Promise<A>): (() => Promise<A>) => {
  let coming: Promise<A> | null = null
  return () => {
    coming ??= load().catch((cause: unknown) => {
      coming = null
      throw cause
    })
    return coming
  }
}

/** For whoever may need it soon: nobody waits for this, and whoever does hears of a failure. */
export const soon = (load: () => Promise<unknown>) => (): void => void load().catch(() => undefined)

/** Asks for it at once, and again with `retry`. */
export const useLater = <A>(load: () => Promise<A>) => {
  const [state, setState] = useState<{ readonly part: A } | "loading" | "failed">("loading")
  const retry = useCallback(() => {
    setState("loading")
    load().then(
      (part) => setState({ part }),
      () => setState("failed"),
    )
  }, [load])
  useEffect(retry, [retry])
  return { state, retry }
}
