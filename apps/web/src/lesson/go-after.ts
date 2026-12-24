/** Going on once the server has answered, unless the learner has chosen another page meanwhile. */
import type { RouterHistory } from "@tanstack/react-router"

/**
 * Goes on when `sent` ends well and the address was still the same all the while. The address changes
 * as soon as the learner chooses another page, also while that page is still loading.
 */
export const goAfter = async <A extends { readonly ok: boolean }>(
  history: Pick<RouterHistory, "location" | "subscribe">,
  sent: Promise<A>,
  go: () => void,
): Promise<A> => {
  // Without the hash: another place on the same step is still the step.
  const { pathname, search } = history.location
  let left = false
  const unsubscribe = history.subscribe(({ location }) => {
    if (location.pathname !== pathname || location.search !== search) left = true
  })
  try {
    const answer = await sent
    if (answer.ok && !left) go()
    return answer
  } finally {
    unsubscribe()
  }
}
