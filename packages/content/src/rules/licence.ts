/**
 * Licence rules (docs/COURSE-FORMAT.md, "Attribution and licences"). All errors. Expected-output
 * files are data, so callers leave them out of a step's code.
 */
import { posix } from "node:path"
import type { AdaptedFrom, ContentProblem } from "@workspace/domain"
import { claimsUpstream, originalMarker, readHeader } from "../header.ts"
import { error, type Location } from "../problem.ts"

/** One code file or code block. */
export interface CodeUnit {
  readonly location: Location
  readonly source: string
}

export interface LessonAttribution {
  /** lesson.yaml. */
  readonly path: string
  readonly adaptedFrom: ReadonlyArray<AdaptedFrom>
  readonly original: boolean
  /** The line of one `adaptedFrom` entry. */
  readonly entryLine: (index: number) => number
  readonly steps: ReadonlyArray<{ readonly id: string; readonly code: ReadonlyArray<CodeUnit> }>
}

const upstreamPath = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_-][A-Za-z0-9_./-]*$/

/** A source file is credited through a page beside it, which includes it. */
const covers = (entry: AdaptedFrom, path: string): boolean =>
  entry.path === path || (path.endsWith(".rs") && posix.dirname(entry.path) === posix.dirname(path))

const adaptedProblem = (
  unit: CodeUnit,
  stepId: string,
  entries: ReadonlyArray<AdaptedFrom>,
  title: string,
): string | null => {
  const header = readHeader(unit.source, title)
  switch (header._tag) {
    case "Original":
      return null
    case "None":
      return `step "${stepId}" is adapted: start this code with the upstream header and a change notice, or with "${originalMarker}"`
    case "Broken":
      return header.message
    case "Upstream": {
      const { notice, full } = header
      if (notice === null) {
        return `add a change notice after the header: "// Modified from ${title} (<path>): <what changed>" or "// Unmodified from ${title} (<path>)."`
      }
      if (notice.path.endsWith(".rs") && !full) {
        return `code from ${notice.path} needs the complete upstream header, all fourteen lines`
      }
      return entries.some((entry) => covers(entry, notice.path))
        ? null
        : `the notice names ${notice.path}, but lesson.yaml does not credit it for step "${stepId}": add the step to that page's adaptedFrom entry`
    }
  }
}

/** `title` is the upstream work, or null for a course with no attribution. */
export const licenceRules = (lesson: LessonAttribution, title: string | null): ReadonlyArray<ContentProblem> => {
  const problems: Array<ContentProblem> = []
  const report = (at: Location, message: string) => problems.push(error(at, message))
  const { path, adaptedFrom, original } = lesson

  if (title === null) {
    if (adaptedFrom.length > 0) {
      report({ path }, "this lesson has adaptedFrom, so course.yaml needs attribution: add it")
    }
    return problems
  }
  if (adaptedFrom.length === 0 && !original) {
    report({ path }, "add adaptedFrom for the upstream pages this lesson uses, or `original: true`")
  }
  if (adaptedFrom.length > 0 && original) {
    report({ path }, "a lesson cannot be `original: true` and have adaptedFrom: keep one")
  }

  const ids = new Set(lesson.steps.map((step) => step.id))
  // A step that could not be read has no id, and may be the one an entry names.
  const allRead = !ids.has("")
  const paths = new Set<string>()
  for (const [index, entry] of adaptedFrom.entries()) {
    const at = { path, line: lesson.entryLine(index) }
    if (!upstreamPath.test(entry.path)) report(at, `"${entry.path}" is not a path in the upstream repository`)
    if (paths.has(entry.path)) report(at, `${entry.path} has two adaptedFrom entries: merge them`)
    paths.add(entry.path)
    for (const step of entry.steps) {
      if (allRead && !ids.has(step)) report(at, `adaptedFrom lists the step "${step}", which is not in this lesson`)
    }
  }

  for (const step of lesson.steps) {
    const entries = adaptedFrom.filter((entry) => entry.steps.some((id) => id === step.id))
    for (const unit of step.code) {
      if (entries.length > 0) {
        const problem = adaptedProblem(unit, step.id, entries, title)
        if (problem !== null) report(unit.location, problem)
      } else if (claimsUpstream(unit.source, title)) {
        const message = `step "${step.id}" is original (no adaptedFrom entry lists it) but its code claims to come from upstream: list the step or remove the header`
        report(unit.location, message)
      }
    }
  }
  return problems
}
