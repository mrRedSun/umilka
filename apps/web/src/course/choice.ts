/** Which of all courses are shown. Pure; the address has the choice (routes/courses/index.tsx). */
import type { CourseListing } from "@workspace/app"
import { fold, wordsOf } from "../lib/fold.ts"

/** With fewer, all of them are seen at once. */
export const mostWithoutFilters = 6

/** What the address says. */
export interface CoursesSearch {
  /** `mine`, or the id of a technology. */
  readonly show?: string | undefined
  readonly q?: string | undefined
}

export interface Choice {
  readonly show: string | undefined
  readonly words: string
}

/** One that leaves nothing out is not offered: "My courses" to a visitor, and the only technology there is. */
export const choicesOf = (courses: ReadonlyArray<CourseListing>): ReadonlyArray<Choice> => {
  const technologies = new Map(courses.map(({ technology: { id, name } }) => [String(id), name]))
  return [
    { show: undefined, words: "All" },
    ...(courses.some(({ progress }) => progress !== null) ? [{ show: "mine", words: "My courses" }] : []),
    ...(technologies.size < 2
      ? []
      : [...technologies]
          .map(([show, words]) => ({ show, words }))
          .sort((a, b) => a.words.localeCompare(b.words, "en"))),
  ]
}

/** Text of the summary, without its marks. */
const textIn = (value: unknown): string => {
  if (typeof value !== "object" || value === null) return ""
  const own = "text" in value && typeof value.text === "string" ? value.text : ""
  return `${own}${Object.values(value).map(textIn).join("")}`
}

const isChosen = ({ technology, progress }: CourseListing, show: string | undefined): boolean =>
  show === undefined || (show === "mine" ? progress !== null && progress.joinedAt !== null : technology.id === show)

/** Every word has to be in the title, the technology or what the card says of the course. The order stays. */
export const chosenOf = (
  courses: ReadonlyArray<CourseListing>,
  { show, q = "" }: CoursesSearch,
): ReadonlyArray<CourseListing> => {
  const words = wordsOf(q)
  return courses.filter((course) => {
    if (!isChosen(course, show)) return false
    const text = fold(`${course.title} ${course.technology.name} ${textIn(course.intro)}`)
    return words.every((word) => text.includes(word))
  })
}
