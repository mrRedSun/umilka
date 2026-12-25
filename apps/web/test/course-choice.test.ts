/** Which courses the filters of the page of all courses leave, and which filters there are. */
import type { CourseListing } from "@workspace/app"
import { CourseId, LessonId, TechnologyId } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { choicesOf, chosenOf } from "../src/course/choice.ts"

const listing = (title: string, technology: string, more: Partial<CourseListing> = {}): CourseListing => ({
  ...{ id: CourseId.make(title.toLowerCase().replace("é", "e").replaceAll(" ", "-")), title },
  technology: { id: TechnologyId.make(technology.toLowerCase()), name: technology },
  intro: [{ _tag: "Paragraph", children: [{ _tag: "Text", text: `About ${title}.` }] }],
  ...{ lessons: 1, minutes: 5, firstLesson: LessonId.make("one") },
  progress: { joinedAt: null, tally: { done: 0, total: 3 }, resume: null },
  ...more,
})
const joined = { joinedAt: 0, tally: { done: 0, total: 3 }, resume: null }
const courses = [
  listing("Rust fundamentals", "Rust", { progress: joined }),
  listing("Async Rust", "Rust"),
  listing("Café services", "Python", {
    intro: [
      {
        _tag: "Paragraph",
        children: [
          { _tag: "Text", text: "Serve " },
          { _tag: "Strong", children: [{ _tag: "Text", text: "requests" }] },
          { _tag: "Text", text: " with " },
          { _tag: "InlineCode", text: "asyncio" },
        ],
      },
    ],
  }),
]
const titles = (search: Parameters<typeof chosenOf>[1], of = courses) => chosenOf(of, search).map(({ title }) => title)

describe("the choices", () => {
  const words = (of: ReadonlyArray<CourseListing>) => choicesOf(of).map((choice) => choice.words)

  it("are all courses, the learner's own, and each technology by its name", () => {
    expect(choicesOf(courses)).toEqual([
      { show: undefined, words: "All" },
      { show: "mine", words: "My courses" },
      { show: "python", words: "Python" },
      { show: "rust", words: "Rust" },
    ])
  })

  it("have no technology when there is one only, and nothing of their own for a visitor", () => {
    expect(words(courses.slice(0, 2))).toEqual(["All", "My courses"])
    expect(words(courses.map((course) => ({ ...course, progress: null })))).toEqual(["All", "Python", "Rust"])
  })
})

describe("the courses that are left", () => {
  it("are those of a technology, or those that are joined", () => {
    expect(titles({ show: "rust" })).toEqual(["Rust fundamentals", "Async Rust"])
    expect(titles({ show: "mine" })).toEqual(["Rust fundamentals"])
    expect(titles({})).toHaveLength(3)
  })

  it("have every word in the title, the technology or the text, whatever the case and the accents", () => {
    expect(titles({ q: "async" })).toEqual(["Async Rust", "Café services"])
    expect(titles({ q: "PYTHON cafe" })).toEqual(["Café services"])
    expect(titles({ q: "serve requests with" })).toEqual(["Café services"])
    expect(titles({ show: "rust", q: "async" })).toEqual(["Async Rust"])
    expect(titles({ q: "paragraph" })).toEqual([])
  })
})
