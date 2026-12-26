/**
 * Which test file is in which part of `pnpm check:e2e --shard=<part>/<parts>`, and the same for `check:deploy`, and the
 * order in which these suites, `check:browser` and `check:sandbox` run their files. Vitest's own split goes by a hash of each name and
 * takes no account of time: of three parts, one took 250 s where another took 140 s. Here the longest files start
 * first and are dealt out one by one, each to the part that has the least so far. Every file that vitest found is
 * in exactly one part.
 */
import { basename } from "node:path"
import { BaseSequencer, type Reporter, type TestModule, type TestSpecification } from "vitest/node"

export type Suite = "e2e" | "browser" | "deploy" | "sandbox"

/**
 * Seconds for each file on a CI runner, in Chromium where there are several engines. Only how even the parts are
 * depends on it, so it may be out of date: a file that is not here counts as half a minute, and a name that no file
 * has any more counts for nothing. A run in CI prints the files whose time is far from the one here (`farOff`).
 */
const measured: Readonly<Record<Suite, Readonly<Record<string, number>>>> = {
  e2e: {
    "courses-page": 78,
    layout: 77,
    quiz: 68,
    header: 65,
    "lesson-tab-order-text": 63,
    accessibility: 61,
    "admin-look": 61,
    "accessibility-steps": 58,
    drafts: 53,
    "lesson-tab-order": 53,
    palette: 49,
    "accounts-forms": 50,
    "accounts-pages": 50,
    accounts: 48,
    "admin-progress": 48,
    explainer: 47,
    lesson: 47,
    "start-in-code": 46,
    settings: 45,
    contrast: 42,
    feedback: 41,
    "home-many-courses": 40,
    "key-presses": 39,
    "leaving-early": 36,
    home: 35,
    sso: 35,
    vim: 33,
    admin: 31,
    course: 30,
    "scroll-keys": 30,
    state: 29,
    "lesson-end": 27,
    "next-step": 26,
    panels: 21,
    traffic: 20,
    still: 19,
    keys: 18,
    "admin-search": 16,
    enrolment: 14,
    "home-courses": 14,
    "more-content": 14,
    "whole-lessons": 10,
    "early-click": 9,
    submits: 9,
    boot: 7,
    "slow-page-change": 7,
    unsupported: 7,
    "auth-matrix": 6,
  },
  browser: {
    motion: 69,
    components: 27,
    vim: 9,
    executor: 6,
    "vim-keys": 5,
    "mac-keys": 3,
    measuring: 3,
    compose: 2,
  },
  deploy: {
    workers: 46,
    production: 34,
    upgrade: 26,
    compiler: 14,
    "one-machine": 14,
    notices: 11,
  },
  // With nsjail, where they take longest.
  sandbox: {
    nsjail: 55,
    "escape-files": 39,
    content: 37,
    shutdown: 25,
    "broken-jail": 22,
    "escape-bombs": 20,
    harness: 19,
    hidden: 12,
  },
}
export const secondsOf = (suite: Suite): ReadonlyMap<string, number> =>
  new Map(Object.entries(measured[suite]).map(([name, seconds]) => [`${name}.test.ts`, seconds]))

const untimed = 30

/** Ties go by name, so that every machine gets the same parts. */
export const longestFirst = <File>(
  files: ReadonlyArray<File>,
  name: (file: File) => string,
  seconds: ReadonlyMap<string, number>,
): Array<File> => {
  const time = (file: File) => seconds.get(name(file)) ?? untimed
  return files.toSorted((a, b) => time(b) - time(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))
}

export const partsOf = <File>(
  files: ReadonlyArray<File>,
  count: number,
  name: (file: File) => string,
  seconds: ReadonlyMap<string, number>,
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

/** For `sequence.sequencer` of a suite's configuration. */
export const inParts = (suite: Suite) => {
  const seconds = secondsOf(suite)
  return class InParts extends BaseSequencer {
    override async shard(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
      const { shard } = this.ctx.config
      // Vitest asks only when it was given --shard, and only for a part from 1 to their number.
      if (shard === undefined) return files
      return [...(partsOf(files, shard.count, fileOf, seconds)[shard.index - 1] ?? [])]
    }

    override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
      return longestFirst(files, fileOf, seconds)
    }
  }
}

/** A line for each file that took far longer or shorter than `seconds` says, or that is not in there. */
export const farOff = (
  took: ReadonlyMap<string, number>,
  seconds: ReadonlyMap<string, number>,
): ReadonlyArray<string> =>
  [...took].flatMap(([file, now]) => {
    const before = seconds.get(file)
    if (before === undefined) return [`${file} took ${Math.round(now)} s and has no time yet`]
    const isFar = Math.abs(now - before) > 10 && (now > before * 1.5 || now < before / 1.5)
    return isFar ? [`${file} took ${Math.round(now)} s, not ${before} s`] : []
  })

/** Says at the end of a run which times in this file are out of date. It fails nothing: a slow machine is no bug. */
export class Timekeeper implements Reporter {
  readonly #suite: Suite
  constructor(suite: Suite) {
    this.#suite = suite
  }
  onTestRunEnd(modules: ReadonlyArray<TestModule>): void {
    const took = new Map(modules.map((file) => [basename(file.moduleId), file.diagnostic().duration / 1000]))
    const lines = farOff(took, secondsOf(this.#suite))
    if (lines.length === 0) return
    process.stdout.write(`::notice title=tests/support/parts.ts is out of date::${lines.join("%0A")}\n`)
  }
}

/** The times are of Chromium on a CI runner, so nowhere else is a comparison worth anything. */
export const reporters = (suite: Suite): Array<"default" | Reporter> =>
  process.env.CI && (process.env.TEST_BROWSER ?? "chromium") === "chromium"
    ? ["default", new Timekeeper(suite)]
    : ["default"]
