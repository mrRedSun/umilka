/**
 * After signing in or out: a new page, not a new route. Nothing one learner loaded, typed or was told
 * stays in memory for the next. It also takes a used link out of the browser's history.
 */
export const enter = (path: string): Promise<never> => {
  window.location.replace(path)
  // The form stays busy until the page is gone.
  return new Promise(() => {})
}
