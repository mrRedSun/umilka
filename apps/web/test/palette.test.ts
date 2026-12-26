/** What the palette offers to whom, and what a query finds. */
import { CourseId, LessonId, StepId } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { type Around, type Entry, groupsOf } from "../src/palette/entries.ts"
import { mostShown, search } from "../src/palette/search.ts"

const course = {
  id: CourseId.make("rust"),
  title: "Rust fundamentals",
  joined: true,
  lessons: [
    {
      id: LessonId.make("values"),
      title: "Types and values",
      module: "Basics",
      steps: [
        { id: StepId.make("hello"), title: "Hello, world", kind: "explainer" },
        { id: StepId.make("add"), title: "Add two numbers", kind: "exercise" },
      ],
    },
    {
      id: LessonId.make("loops"),
      title: "Loops",
      module: "Control flow",
      steps: [{ id: StepId.make("loop-quiz"), title: "Which loop ends?", kind: "quiz" }],
    },
  ],
} as const

const learner = { username: "ada", displayName: "Ada", admin: "no" } as const
const gone: Array<unknown> = []
const around = (more: Partial<Around> = {}): Around => ({
  visitor: { learner, accounts: true, courses: [course] },
  contents: [course],
  here: {},
  actions: [],
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the router's type is generic over every route, and only the address is looked at
  navigate: (async (to: unknown) => void gone.push(to)) as Around["navigate"],
  chooseTheme: () => {},
  signOut: () => {},
  startCourse: async (id) => void gone.push({ start: id }),
  ...more,
})
const titles = (more: Partial<Around> = {}, query = "") =>
  search(groupsOf(around(more)), query).groups.map(({ label, items }) => [label, items.map(({ entry }) => entry.title)])
const pages = (more: Partial<Around>) => titles(more).find(([label]) => label === "Go to")?.[1]

describe("what is offered", () => {
  it("is every page, lesson and setting of the learner", () => {
    expect(titles()).toEqual([
      ["Go to", ["Home", "Courses", "Rust fundamentals", "Settings", "What's new", "Credits and licences"]],
      ["Lessons", ["Types and values", "Loops"]],
      ["Your settings", ["Light theme", "Dark theme", "Theme of your system", "Sign out"]],
    ])
  })

  it.each(["yes", "needs-sso"] as const)("has the admin pages for an admin (%s) only", (admin) => {
    const visitor = { learner: { ...learner, admin }, accounts: true, courses: [course] }
    expect(pages({ visitor })).toEqual(expect.arrayContaining(["Users", "Invites", "Audit log"]))
    expect(pages({})).not.toContain("Users")
  })

  it("is only what is public for somebody who is signed out", () => {
    const visitor = { learner: null, accounts: true, courses: [] }
    expect(titles({ visitor, contents: [] })).toEqual([
      ["Go to", ["Sign in", "Courses", "What's new", "Credits and licences"]],
      ["Your settings", ["Light theme", "Dark theme", "Theme of your system"]],
    ])
  })

  it("has no account to leave with the development learner", () => {
    const visitor = { learner, accounts: false, courses: [course] }
    expect(titles({ visitor }).flat(2)).not.toContain("Sign out")
  })

  it("begins with what the page can do and the steps of the open lesson", () => {
    const here = { courseId: "rust", lessonId: "values" }
    const actions = [{ title: "Run", shortcut: "run", run: () => {} }] as const
    expect(titles({ here, actions }).slice(0, 2)).toEqual([
      ["On this page", ["Run"]],
      ["Steps in this lesson", ["Hello, world", "Add two numbers"]],
    ])
  })

  it("goes to the step that was chosen", async () => {
    const [found] = search(groupsOf(around()), "which loop").groups
    await found?.items[0]?.entry.run()
    expect(gone).toEqual([
      {
        to: "/learn/$courseId/$lessonId",
        params: { courseId: "rust", lessonId: "loops" },
        search: { step: "loop-quiz" },
      },
    ])
  })

  it("starts each course that is not joined, once somebody looks for that", async () => {
    const other = { ...course, id: CourseId.make("async"), title: "Async Rust", joined: false }
    const third = { ...other, id: CourseId.make("unsafe"), title: "Unsafe Rust" }
    const contents = [course, other, third]
    const starts = (more: Partial<Around>, query: string) =>
      search(groupsOf(around({ contents, ...more })), query)
        .groups.find(({ label }) => label === "Start a course")
        ?.items.map(({ entry }) => entry)
    expect(starts({}, "")).toBeUndefined()
    expect(starts({}, "start")?.map(({ title, place }) => [title, place])).toEqual([
      ["Start course", "Async Rust"],
      ["Start course", "Unsafe Rust"],
    ])
    // The page of a course has it itself.
    expect(starts({ here: { courseId: "async" } }, "start course")?.map(({ place }) => place)).toEqual(["Unsafe Rust"])
    gone.splice(0)
    await starts({}, "start async")?.[0]?.run()
    expect(gone).toEqual([{ start: "async" }])
  })

  it("has an id of its own for every entry", () => {
    const ids = search(groupsOf(around({ here: { courseId: "rust", lessonId: "values" } })), "o").groups.flatMap(
      ({ items }) => items.map(({ entry }: { entry: Entry }) => entry.id),
    )
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe("a query", () => {
  const entries = (...names: ReadonlyArray<string>) => names.map((title) => ({ title, place: null }))
  const found = (query: string, ...names: ReadonlyArray<string>) =>
    search([{ label: "All", entries: entries(...names) }], query).groups.flatMap(({ items }) =>
      items.map(({ entry }) => entry.title),
    )

  it("finds steps of other lessons too, by the name of the lesson as well", () => {
    expect(titles({}, "loop")).toEqual([
      ["Lessons", ["Loops"]],
      ["Steps in other lessons", ["Which loop ends?"]],
    ])
    expect(titles({}, "types hello")).toEqual([["Steps in other lessons", ["Hello, world"]]])
  })

  it("puts the start of a title before the start of a word, and that before the middle of one", () => {
    expect(found("loop", "Unlooped", "A loop", "Loops")).toEqual(["Loops", "A loop", "Unlooped"])
  })

  it("needs every word, in any order, whatever the case and the accents", () => {
    expect(found("  VALUE cafe ", "Café values", "Values", "Café")).toEqual(["Café values"])
  })

  it("finds nothing without a complaint, also with signs that mean something elsewhere", () => {
    for (const query of ["zzz", "(", "[a", "\\", ".*"]) expect(found(query, "Loops")).toEqual([])
    expect(found("&str", "What is a &str?")).toEqual(["What is a &str?"])
  })

  it("marks what it found, joined where two words overlap", () => {
    const marks = (query: string, title: string) =>
      search([{ label: "All", entries: entries(title) }], query).groups[0]?.items[0]?.marks
    expect(marks("ab bc", "abcd ab")).toEqual([[0, 3]])
    expect(marks("two add", "Add two numbers")).toEqual([
      [0, 3],
      [4, 7],
    ])
    expect(marks("", "Loops")).toEqual([])
  })

  it("shows no more than anyone reads, and says how many there are", () => {
    const many = Array.from({ length: mostShown + 7 }, (_, index) => `Step ${index}`)
    const results = search(
      [
        { label: "One", entries: entries(...many) },
        { label: "Two", entries: entries("Step") },
      ],
      "step",
    )
    expect(results.total).toBe(mostShown + 8)
    expect(results.groups.flatMap(({ items }) => items)).toHaveLength(mostShown)
  })
})
