/**
 * The course lock (docs/COURSE-FORMAT.md, "Versions and progress"): which step ids were ever
 * published, with their kind and fingerprint, and what a change to them asks of the version.
 *
 *   change since the lock                 version
 *   a step retired                        major
 *   a step added, a fingerprint changed   minor
 *   anything else                         none needed
 */
import { behaviorOf, type Course, CourseLock, type StepId } from "@workspace/domain"
import { Result, Schema } from "effect"

export interface LockProblem {
  /** The step it is about, or "version" or null for the lock as a whole. */
  readonly step: string | null
  readonly subject: "step" | "version" | "lock"
  readonly message: string
}

type Entry = CourseLock["steps"][StepId]

export interface LockChanges {
  readonly added: ReadonlyArray<string>
  readonly changed: ReadonlyArray<string>
  readonly retired: ReadonlyArray<string>
}

type Bump = "major" | "minor" | "none"

const bumpOf = ({ added, changed, retired }: LockChanges): Bump =>
  retired.length > 0 ? "major" : added.length + changed.length > 0 ? "minor" : "none"

const parts = (version: string): readonly [number, number, number] => {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number)
  return [major, minor, patch]
}

const compareVersions = (a: string, b: string): number => {
  const [left, right] = [parts(a), parts(b)]
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

/** The smallest version that is enough after `locked` for this kind of change. */
const atLeast = (locked: string, bump: Bump): string => {
  const [major, minor] = parts(locked)
  return bump === "major" ? `${major + 1}.0.0` : bump === "minor" ? `${major}.${minor + 1}.0` : locked
}

/** Every step of the course as the lock records it, in course order. */
export const lockEntries = (course: Course): ReadonlyMap<StepId, Omit<Entry, "status">> =>
  new Map(
    course.modules.flatMap((module) =>
      module.lessons.flatMap((lesson) =>
        lesson.steps.map(
          (step) => [step.id, { kind: step._tag, fingerprint: behaviorOf(step).fingerprint() }] as const,
        ),
      ),
    ),
  )

const lockedEntries = (lock: CourseLock | null): ReadonlyArray<readonly [string, Entry]> =>
  lock === null ? [] : Object.entries(lock.steps)

/** What differs, and the differences that no version makes acceptable. */
const compare = (course: Course, lock: CourseLock | null, retire: ReadonlySet<string>) => {
  const current = new Map<string, Omit<Entry, "status">>(lockEntries(course))
  const locked = new Map(lockedEntries(lock))
  const problems: Array<LockProblem> = []
  const added: Array<string> = []
  const changed: Array<string> = []
  const retired: Array<string> = []
  const missing: Array<string> = []
  const report = (step: string | null, message: string, subject: LockProblem["subject"] = "step") =>
    problems.push({ step, subject, message })

  if (lock !== null && lock.course !== course.id) {
    report(null, `the lock is for "${lock.course}": a course id never changes, so restore "${lock.course}"`, "lock")
  }
  for (const [id, entry] of current) {
    const before = locked.get(id)
    if (before === undefined) added.push(id)
    else if (before.status === "retired") {
      report(id, `the step id "${id}" was retired and cannot be used again: give this step a new id`)
    } else if (before.kind !== entry.kind) {
      report(id, `"${id}" was published as ${before.kind}: retire it and add the ${entry.kind} under a new id`)
    } else if (before.fingerprint !== entry.fingerprint) changed.push(id)
  }
  for (const [id, before] of locked) {
    if (before.status === "retired" || current.has(id)) continue
    if (retire.has(id)) retired.push(id)
    else missing.push(id)
  }
  for (const id of retire) {
    if (current.has(id)) report(id, `"${id}" is still in the course: remove the step before retiring it`)
    else if (locked.get(id)?.status !== "active") report(null, `"${id}" is not an active step in the lock`, "lock")
  }
  return { changes: { added, changed, retired }, missing, problems }
}

/** Why the version is not enough for these changes, or null. */
const versionProblem = (course: Course, lock: CourseLock, changes: LockChanges): LockProblem | null => {
  const bump = bumpOf(changes)
  const report = (message: string): LockProblem => ({ step: null, subject: "version", message })
  if (compareVersions(course.version, lock.version) < 0) {
    return report(`version ${course.version} is older than the locked ${lock.version}: raise it`)
  }
  const needed = atLeast(lock.version, bump)
  if (bump === "none" || compareVersions(course.version, needed) >= 0) return null
  const why = bump === "major" ? "steps were retired" : "steps were added or their checks or answers changed"
  return report(`${why} since ${lock.version}, a ${bump} change: set version to ${needed} or later`)
}

/**
 * What `check-lock` reports: the lock must describe the course exactly. A step that is missing
 * counts as waiting to be retired when the version is judged.
 */
export const checkLock = (course: Course, lock: CourseLock | null): ReadonlyArray<LockProblem> => {
  if (lock === null) return [{ step: null, subject: "lock", message: "there is no lock: run pnpm content lock" }]
  const { changes, missing, problems } = compare(course, lock, new Set())
  const version = versionProblem(course, lock, { ...changes, retired: missing })
  const stale = (step: string | null, message: string): LockProblem => ({ step, subject: "step", message })
  const found = [
    ...problems,
    ...(version === null ? [] : [version]),
    ...changes.added.map((id) => stale(id, `"${id}" is not in the lock: run pnpm content lock`)),
    ...changes.changed.map((id) =>
      stale(id, `the fingerprint of "${id}" changed, so completions turn Outdated: run pnpm content lock`),
    ),
    ...missing.map(
      (id): LockProblem => ({
        step: null,
        subject: "lock",
        message: `the step "${id}" is gone: restore it, or run pnpm content lock --retire ${id}`,
      }),
    ),
  ]
  if (found.length === 0 && course.version !== lock.version) {
    const message = `the lock records version ${lock.version} and course.yaml says ${course.version}: run pnpm content lock`
    return [{ step: null, subject: "version", message }]
  }
  return found
}

export interface NextLock {
  readonly lock: CourseLock
  readonly changes: LockChanges
}

/** What `lock` writes, or why it will not. Entries are never deleted. */
export const nextLock = (
  course: Course,
  lock: CourseLock | null,
  retire: ReadonlyArray<string>,
): Result.Result<NextLock, ReadonlyArray<LockProblem>> => {
  const { changes, missing, problems } = compare(course, lock, new Set(retire))
  const version = lock === null ? null : versionProblem(course, lock, changes)
  const refused: Array<LockProblem> = [
    ...problems,
    ...missing.map(
      (id): LockProblem => ({
        step: null,
        subject: "lock",
        message: `the step "${id}" is gone: restore it, or retire it with --retire ${id}`,
      }),
    ),
    ...(version === null ? [] : [version]),
  ]
  if (refused.length > 0) return Result.fail(refused)

  const steps = new Map<string, Entry>(lockedEntries(lock))
  for (const [id, entry] of lockEntries(course)) steps.set(id, { ...entry, status: "active" })
  for (const id of changes.retired) {
    const before = steps.get(id)
    if (before !== undefined) steps.set(id, { ...before, status: "retired" })
  }
  const sorted = Object.fromEntries([...steps].sort(([a], [b]) => (a < b ? -1 : 1)))
  return Result.succeed({
    lock: Schema.decodeUnknownSync(CourseLock)({ course: course.id, version: course.version, steps: sorted }),
    changes,
  })
}

/** The committed form: stable key order, so a diff shows only what changed. */
export const serializeLock = (lock: CourseLock): string =>
  `${JSON.stringify(Schema.encodeSync(CourseLock)(lock), null, 2)}\n`
