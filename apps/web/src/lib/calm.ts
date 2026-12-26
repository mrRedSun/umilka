let query: MediaQueryList | undefined

/** The learner asked their system for less motion. Asked each time, because they may change it. */
export const isCalm = (): boolean => {
  query ??= window.matchMedia("(prefers-reduced-motion: reduce)")
  return query.matches
}

/** How the page scrolls to something by itself. */
export const behaviour = (): ScrollBehavior => (isCalm() ? "auto" : "smooth")
