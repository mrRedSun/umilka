/**
 * Technology registry (isomorphic facet). Server, SSR and the content CLI read this list.
 * Adding Python: `import { python } from "@workspace/tech-python"` and append it. Core untouched.
 */
import { rust } from "@workspace/tech-rust"

export const technologies = [rust] as const

