/**
 * To another page for good: a new page, not a new route. After signing in or out, nothing one learner
 * loaded, typed or was told stays in memory for the next. It also takes a used link out of the
 * browser's history.
 *
 * The form that called stays busy until the page is gone. When it does not go, or the browser brings
 * it back from its history as it was, the form ends with what to do.
 */
const goneWithinMs = 20_000

type Stayed = Promise<{ readonly form: string }>

export const enter = (path: string): Stayed => {
  window.location.replace(path)
  return untilGone("That worked, but the next page did not load. Reload this page to go on.")
}

/** To the identity provider. This page stays in the history, so "back" from there leads here. */
export const leaveFor = (address: string): Stayed => {
  window.location.assign(address)
  return untilGone("You are still here: the sign-in page of the other site did not open, or you came back. Try again.")
}

const untilGone = (words: string): Stayed =>
  new Promise((resolve) => {
    const stay = () => {
      clearTimeout(timer)
      window.removeEventListener("pageshow", back)
      resolve({ form: words })
    }
    const back = ({ persisted }: PageTransitionEvent) => {
      if (persisted) stay()
    }
    const timer = setTimeout(stay, goneWithinMs)
    window.addEventListener("pageshow", back)
  })
