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
    layout: 90,
    "admin-look": 85,
    "accounts-pages": 84,
    explainer: 81,
    "courses-page": 79,
    quiz: 79,
    "accessibility-steps": 75,
    palette: 73,
    accessibility: 72,
    header: 71,
    contrast: 65,
    "lesson-tab-order-text": 64,
    lesson: 61,
    accounts: 58,
    drafts: 57,
    "start-in-code": 55,
    "admin-progress": 51,
    "home-many-courses": 51,
    "lesson-tab-order": 50,
    feedback: 47,
    sso: 43,
    course: 42,
    settings: 42,
    home: 41,
    "key-presses": 39,
    state: 39,
    "leaving-early": 36,
    "next-step": 32,
    vim: 32,
    admin: 31,
    keys: 26,
    "lesson-end": 26,
    "scroll-keys": 26,
    traffic: 24,
    panels: 21,
    "admin-search": 19,
    "early-click": 17,
    still: 16,
    "home-courses": 15,
    "more-content": 15,
    "whole-lessons": 13,
    enrolment: 12,
    submits: 11,
    "auth-matrix": 8,
    boot: 8,
    "slow-page-change": 7,
    unsupported: 5,
  },
  browser: {
    motion: 67,
    components: 34,
    vim: 11,
    executor: 9,
    "vim-keys": 7,
    "mac-keys": 6,
    compose: 5,
    measuring: 5,
  },
  deploy: {
    workers: 50,
    production: 32,
    upgrade: 23,
    compiler: 14,
    "one-machine": 14,
    notices: 10,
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
