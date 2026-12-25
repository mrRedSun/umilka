/**
 * What admins see of learning. Pure: what is stored has been read already. It counts with the functions of the
 * learner's own pages, so an admin and a learner never see different numbers.
 */
import {
  type Catalog,
  type CourseId,
  type CourseIndex,
  courseTally,
  type ProgressRecord,
  type StepId,
  type UserId,
} from "@workspace/domain"
import { lastWorkOf } from "./overview.ts"
import type { ByLearnerAndCourse, Enrolment } from "./ports.ts"
import type { CourseReport, CoursesJoined, LearnerCourses } from "./services.ts"

/** What was read about the learners in question. */
export interface Work {
  readonly records: ByLearnerAndCourse<ReadonlyMap<StepId, ProgressRecord>>
  readonly draftTimes: ByLearnerAndCourse<number>
}

export const activeWithinMs = 30 * 24 * 60 * 60 * 1000

const recordsOf = (records: Work["records"], userId: UserId, courseId: CourseId) =>
  records.get(userId)?.get(courseId) ?? new Map<StepId, ProgressRecord>()

export const standingIn = (
  index: CourseIndex,
  { userId, joinedAt, leftAt }: Omit<Enrolment, "courseId">,
  work: Work,
) => {
  const records = recordsOf(work.records, userId, index.course.id)
  return {
    joinedAt,
    leftAt,
    tally: courseTally(index, records).course,
    lastWorkedAt: lastWorkOf(records, work.draftTimes.get(userId)?.get(index.course.id)),
  }
}

const isFinished = ({ done, total }: { readonly done: number; readonly total: number }) => done === total

/** By learner. A course that has left the catalog is shown nowhere. */
export const coursesJoined = (
  catalog: Catalog,
  enrolments: ReadonlyArray<Enrolment>,
  records: Work["records"],
): ((userId: UserId) => CoursesJoined) => {
  const counted = new Map<UserId, { joined: number; finished: number }>()
  for (const { userId, courseId, leftAt } of enrolments) {
    const index = catalog.get(courseId)
    if (index === undefined || leftAt !== null) continue
    const count = counted.get(userId) ?? { joined: 0, finished: 0 }
    count.joined++
    if (isFinished(courseTally(index, recordsOf(records, userId, courseId)).course)) count.finished++
    counted.set(userId, count)
  }
  return (userId) => counted.get(userId) ?? { joined: 0, finished: 0 }
}

/** One learner's courses: the ones they are in first, the one worked on last at the top. */
export const coursesOfLearner = (
  catalog: Catalog,
  enrolments: ReadonlyArray<Enrolment>,
  work: Work,
): LearnerCourses["courses"] => {
  const own = new Map(enrolments.map((enrolment) => [enrolment.courseId, enrolment]))
  return [...catalog.values()]
    .flatMap((index) => {
      const { id, title } = index.course
      const enrolment = own.get(id)
      return enrolment === undefined ? [] : [{ id, title, ...standingIn(index, enrolment, work) }]
    })
    .sort(
      (a, b) => Number(a.leftAt !== null) - Number(b.leftAt !== null) || (b.lastWorkedAt ?? 0) - (a.lastWorkedAt ?? 0),
    )
}

export const courseReports = (
  catalog: Catalog,
  enrolments: ReadonlyArray<Enrolment>,
  work: Work,
  now: number,
): ReadonlyArray<CourseReport> => {
  const joinedIn = new Map<CourseId, Array<Enrolment>>()
  for (const enrolment of enrolments) {
    if (enrolment.leftAt !== null) continue
    const joined = joinedIn.get(enrolment.courseId) ?? []
    joinedIn.set(enrolment.courseId, joined)
    joined.push(enrolment)
  }
  return [...catalog.values()].map((index) => {
    const { id, title, version } = index.course
    const standings = (joinedIn.get(id) ?? []).map((enrolment) => standingIn(index, enrolment, work))
    return {
      ...{ id, title, version, joined: standings.length },
      active: standings.filter(({ lastWorkedAt }) => lastWorkedAt !== null && lastWorkedAt >= now - activeWithinMs)
        .length,
      finished: standings.filter(({ tally }) => isFinished(tally)).length,
    }
  })
}
