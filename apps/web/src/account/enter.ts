/**
 * To another page for good: a new page, not a new route. After signing in or out, nothing one learner
 * loaded, typed or was told stays in memory for the next. It also takes a used link out of the
 * browser's history.
 *
 * The form that called stays busy until the page is gone. When it does not go, or the browser brings
 * it back from its history as it was, the form ends with what to do.
 */
const goneWithinMs = 20_000

export const enter = (path: string): Promise<{ readonly form: string }> => {
  window.location.replace(path)
  return new Promise((resolve) => {
    const stay = () => {
      clearTimeout(timer)
      window.removeEventListener("pageshow", back)
      resolve({ form: "That worked, but the next page did not load. Reload this page to go on." })
    }
    const back = ({ persisted }: PageTransitionEvent) => {
      if (persisted) stay()
    }
    const timer = setTimeout(stay, goneWithinMs)
    window.addEventListener("pageshow", back)
  })
}
