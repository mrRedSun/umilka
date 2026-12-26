/** The state of a lesson, a module or a course, in a column of its own. */
import { State } from "../components/state.tsx"
import type { StateWords } from "./words.ts"

export const StateOf = ({ state }: { readonly state: StateWords | null }) =>
  state === null ? null : (
    <State is={state.is} className={state.is === "open" ? "text-muted-foreground" : ""}>
      {state.words}
    </State>
  )
