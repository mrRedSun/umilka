import type { LessonOverview, ModuleOverview, Resume } from "@workspace/app"
import { LessonId, ModuleId, StepId } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { courseStretches, stepStretches } from "../src/components/stitches.tsx"
import { courseState, duration, insideWords, lessonState, moduleState, tallyWords } from "../src/course/words.ts"

const lesson = (done: number | null, steps: LessonOverview["steps"] = ["explainer", "quiz"]): LessonOverview => ({
  ...{ id: LessonId.make("one"), title: "One", minutes: 5, objectives: [] },
  ...{ steps, done },
})
const module = (...done: ReadonlyArray<number | null>): ModuleOverview => ({
  ...{ id: ModuleId.make("basics"), title: "Basics", summary: "" },
  lessons: done.map((count) => lesson(count)),
})

describe("the words for a course", () => {
  it("counts hours only when there are some", () => {
    expect([0, 48, 60, 144].map(duration)).toEqual(["0 min", "48 min", "1 h", "2 h 24 min"])
  })

  it("says what is in a lesson, and nothing about what is not", () => {
    expect(insideWords(lesson(0, ["explainer", "exercise", "exercise", "quiz"]))).toBe("1 to read, 2 exercises, 1 quiz")
    expect(insideWords(lesson(0, ["quiz", "quiz"]))).toBe("2 quizzes")
  })

  it("says how far everything is, and nothing for a visitor", () => {
    expect([null, 0, 1, 2].map((done) => lessonState(lesson(done))?.words)).toEqual([
      ...[undefined, "Not started", "1 of 2 steps", "Done"],
    ])
    expect([[null], [0, 0], [1, 0], [2, 0], [2, 2]].map((done) => moduleState(module(...done))?.words)).toEqual([
      ...[undefined, "Not started", "In progress", "1 of 2 lessons", "Done"],
    ])
    expect([0, 3, 12].map((done) => courseState({ tally: { done, total: 12 } }).words)).toEqual([
      ...["Not started", "3 of 12 steps", "Done"],
    ])
    expect(tallyWords({ done: 3, total: 12 })).toBe("3 of 12 steps done.")
    expect(tallyWords({ done: 12, total: 12 })).toBe("All 12 steps done.")
  })
})

describe("the stitches", () => {
  const sewn = (done: number, total: number) => courseStretches({ done, total }).map(({ columns }) => columns)

  it("are as many for every course, and show the first step and the last one missing", () => {
    const tallies = [
      [0, 12],
      [1, 1000],
      [6, 12],
      [999, 1000],
      [12, 12],
    ] as const
    for (const [done, total] of tallies) expect(sewn(done, total).reduce((sum, columns) => sum + columns, 0)).toBe(84)
    expect(sewn(0, 12)[0]).toBe(0)
    expect(sewn(1, 1000)[0]).toBe(1)
    expect(sewn(999, 1000)).toEqual([82, 1, 1])
  })

  it("mark the step to go on with, also when a later one is done already", () => {
    const resume: Resume = {
      ...{ lessonId: LessonId.make("one"), lessonTitle: "One", lessonSteps: [true, false, true, false] },
      ...{ stepId: StepId.make("two"), stepTitle: "Two", stepKind: "quiz" as const, stepNumber: 2, stepMinutes: 1 },
    }
    expect(stepStretches(resume).map(({ is }) => is)).toEqual(["done", "current", "done", "open"])
  })
})
