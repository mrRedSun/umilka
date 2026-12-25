/** How far somebody is in a course, as the columns of the lists that say it. */
import type { CourseLearner } from "@workspace/app"
import { LogOut } from "lucide-react"
import { State } from "../components/state.tsx"
import { courseStretches, Seam } from "../components/stitches.tsx"
import { courseState, tallyWords } from "../course/words.ts"
import { utcDay } from "../lib/time.ts"
import type { Column } from "./table.tsx"

export type Standing = Pick<CourseLearner, "joinedAt" | "leftAt" | "tally" | "lastWorkedAt">

/** Said under the title of every page with progress on it. */
export const selfReported = "Exercises count as done when the learner's own browser says so: that is self-reported."

export const standingColumns: ReadonlyArray<Column<Standing>> = [
  {
    name: "Progress",
    long: true,
    wide: true,
    show: ({ tally }) => (
      // The sentence of the learner's own course page, and the same stitches as on Home.
      <span className="grid gap-1.5">
        <State is={courseState({ tally }).is}>{tallyWords(tally)}</State>
        <Seam stretches={courseStretches(tally, 42)} className="w-64 max-w-full" />
      </span>
    ),
  },
  { name: "Joined on", show: ({ joinedAt }) => utcDay(joinedAt) },
  { name: "Last worked", show: ({ lastWorkedAt }) => (lastWorkedAt === null ? "Not yet" : utcDay(lastWorkedAt)) },
  {
    name: "Enrolment",
    show: ({ leftAt }) =>
      leftAt === null ? (
        "Joined"
      ) : (
        <span className="inline-flex items-center gap-2 font-semibold">
          <LogOut aria-hidden="true" className="size-4.5 shrink-0" />
          <span>
            Left on <span className="whitespace-nowrap">{utcDay(leftAt)}</span>
          </span>
        </span>
      ),
  },
]
