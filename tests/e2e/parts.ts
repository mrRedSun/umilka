/**
 * Which test file is in which part of `pnpm check:e2e --shard=<part>/<parts>`, and the order in which a part
 * runs its files. Vitest's own split goes by a hash of each name and takes no account of time: of three parts,
 * one took 250 s where another took 140 s. Here the longest files start first and are dealt out one by one,
 * each to the part that has the least so far. Every file that vitest found is in exactly one part.
 */
import { basename } from "node:path"
import { BaseSequencer, type TestSpecification } from "vitest/node"

/**
 * Seconds for each file in Chromium on a CI runner, from the job's log: `✓ <name>.test.ts (n tests) 1234ms`.
 * Only how even the parts are depends on it, so it may be out of date: a file that is not here counts as half a
 * minute, and a name that no file has any more counts for nothing.
 */
const measured: ReadonlyMap<string, number> = new Map(
  Object.entries({
    accessibility: 126,
    "courses-page": 81,
    quiz: 75,
    "accounts-pages": 68,
    "admin-look": 61,
    layout: 60,
    explainer: 54,
    drafts: 52,
    header: 52,
    palette: 48,
    settings: 46,
    lesson: 45,
    "home-many-courses": 43,
    accounts: 42,
    "admin-progress": 41,
    home: 37,
    "start-in-code": 37,
    feedback: 36,
    course: 34,
    sso: 29,
    state: 28,
    contrast: 26,
    "key-presses": 26,
    "lesson-end": 25,
    vim: 25,
    "scroll-keys": 24,
    "next-step": 23,
    admin: 21,
    traffic: 20,
    still: 17,
    "home-courses": 16,
    "admin-search": 15,
    keys: 15,
    panels: 14,
    "more-content": 12,
    enrolment: 9,
    "whole-lessons": 9,
    "early-click": 8,
    "auth-matrix": 7,
    "slow-page-change": 7,
    submits: 7,
    boot: 5,
    unsupported: 5,
  }).map(([name, seconds]) => [`${name}.test.ts`, seconds]),
)

const untimed = 30

/** Ties go by name, so that every machine gets the same parts. */
export const longestFirst = <File>(
  files: ReadonlyArray<File>,
  name: (file: File) => string,
  seconds: ReadonlyMap<string, number> = measured,
): Array<File> => {
  const time = (file: File) => seconds.get(name(file)) ?? untimed
  return files.toSorted((a, b) => time(b) - time(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))
}

export const partsOf = <File>(
  files: ReadonlyArray<File>,
  count: number,
  name: (file: File) => string,
  seconds: ReadonlyMap<string, number> = measured,
): ReadonlyArray<ReadonlyArray<File>> => {
  const parts = Array.from({ length: count }, (): { total: number; files: Array<File> } => ({ total: 0, files: [] }))
  for (const file of longestFirst(files, name, seconds)) {
    const least = parts.reduce((best, part) => (part.total < best.total ? part : best))
    least.files.push(file)
    least.total += seconds.get(name(file)) ?? untimed
  }
  return parts.map((part) => part.files)
}

const fileOf = (spec: TestSpecification) => basename(spec.moduleId)

export class InParts extends BaseSequencer {
  override async shard(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const { shard } = this.ctx.config
    // Vitest asks only when it was given --shard, and only for a part from 1 to their number.
    if (shard === undefined) return files
    return [...(partsOf(files, shard.count, fileOf)[shard.index - 1] ?? [])]
  }

  override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    return longestFirst(files, fileOf)
  }
}
