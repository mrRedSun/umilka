/** From fields to the address: once whoever types has stopped, and not after they have left the page. */
import type { RouterHistory } from "@tanstack/react-router"

export const typingPauseMs = 300

/** `go` puts what the fields say into the address. */
export const watchTyping = (history: Pick<RouterHistory, "location" | "subscribe">, go: () => void) => {
  const { pathname } = history.location
  let waiting: ReturnType<typeof setTimeout> | undefined
  let going = false
  let behind = false
  const stop = () => clearTimeout(waiting)
  const unsubscribe = history.subscribe(({ location }) => {
    if (location.pathname !== pathname) stop()
    behind = !going
  })
  const goNow = () => {
    stop()
    going = true
    try {
      go()
    } finally {
      going = false
    }
  }
  return {
    changed: () => {
      stop()
      waiting = setTimeout(goNow, typingPauseMs)
    },
    goNow,
    /** Whether something else changed the address last, such as a link or "back". */
    behind: () => behind,
    stop,
    end: () => {
      stop()
      unsubscribe()
    },
  }
}
