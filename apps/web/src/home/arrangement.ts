/** Where the learner's courses and the contents of the first one stand on Home. Pure. */
import type { ModuleOverview } from "@workspace/app"
import { isShort } from "../course/words.ts"

export interface Arrangement {
  /** "beside": in a column beside the card. "wide": below the card, over the whole page. */
  readonly list: "beside" | "wide"
  /** "under-list" and "beside-card" are in the two columns, "wide" is below the list. */
  readonly contents: "under-list" | "beside-card" | "wide"
}

/** With more, the contents of the first one are in the other column. */
const mostAboveContents = 3
/** More would make a column much longer than the one beside it. */
const mostBeside = 6

export const arrangementOf = (courses: number, modules: ReadonlyArray<ModuleOverview>): Arrangement => {
  if (courses <= mostAboveContents) return { list: "beside", contents: "under-list" }
  if (courses <= mostBeside) return { list: "beside", contents: "beside-card" }
  // Only the card is beside them there, so they have to be short.
  return { list: "wide", contents: isShort(modules) ? "beside-card" : "wide" }
}
