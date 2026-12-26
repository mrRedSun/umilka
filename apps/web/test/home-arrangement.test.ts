import type { ModuleOverview } from "@workspace/app"
import { LessonId, ModuleId } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { arrangementOf } from "../src/home/arrangement.ts"

const moduleOf = (lessons: number): ModuleOverview => ({
  ...{ id: ModuleId.make("start"), title: "Start", summary: "" },
  lessons: Array.from({ length: lessons }, (_, n) => ({
    ...{ id: LessonId.make(`part-${n}`), title: `Part ${n}`, minutes: 5, objectives: [], steps: [], done: 0 },
  })),
})
const [short, long] = [[moduleOf(2)], [moduleOf(40)]]

describe("where the learner's courses stand", () => {
  it.each([
    [1, long, "beside", "under-list"],
    [3, short, "beside", "under-list"],
    [4, long, "beside", "beside-card"],
    [6, short, "beside", "beside-card"],
    [7, short, "wide", "beside-card"],
    [7, long, "wide", "wide"],
  ] as const)("%s of them", (courses, modules, list, contents) => {
    expect(arrangementOf(courses, modules)).toEqual({ list, contents })
  })
})
