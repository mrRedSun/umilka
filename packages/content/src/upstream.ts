/**
 * `content upstream`: compares attribution with the pinned upstream commit. It reads only; a
 * person still judges whether a "Modified" notice says what changed, using the printed diff.
 */
import type { AdaptedFrom, Attribution, ContentProblem, Technology } from "@workspace/domain"
import { Context, Effect, Layer, Result, Schema } from "effect"
import { fromMarkdown } from "mdast-util-from-markdown"
import { diffLines } from "./diff.ts"
import { readHeader } from "./header.ts"
import { error, type Location } from "./problem.ts"
import type { CodeUnit, LessonAttribution } from "./rules/licence.ts"

export class UpstreamUnreachable extends Schema.TaggedError<UpstreamUnreachable>()("UpstreamUnreachable", {
  detail: Schema.String,
}) {}

/** GET of one public file. */
export class UpstreamFetch extends Context.Service<
  UpstreamFetch,
  {
    readonly get: (
      url: string,
    ) => Effect.Effect<{ readonly status: number; readonly text: string }, UpstreamUnreachable>
  }
>()("content/UpstreamFetch") {}

const maxBytes = 1024 * 1024

export const UpstreamFetchLive = Layer.succeed(
  UpstreamFetch,
  UpstreamFetch.of({
    get: (url) =>
      Effect.tryPromise({
        try: async (signal) => {
          const timeout = AbortSignal.any([signal, AbortSignal.timeout(20_000)])
          const response = await fetch(url, { redirect: "error", signal: timeout })
          const text = await response.text()
          if (text.length > maxBytes) throw new Error("the response is larger than 1 MiB")
          return { status: response.status, text }
        },
        catch: (cause) => new UpstreamUnreachable({ detail: cause instanceof Error ? cause.message : String(cause) }),
      }),
  }),
)

export interface UpstreamCourse {
  /** course.yaml. */
  readonly path: string
  readonly attribution: Attribution
  readonly technology: Technology
  readonly lessons: ReadonlyArray<LessonAttribution>
}

export interface UpstreamReport {
  readonly problems: ReadonlyArray<ContentProblem>
  /** What each "Modified" notice stands for. */
  readonly diffs: ReadonlyArray<string>
  readonly pages: number
  readonly blocks: number
}

/** `https://github.com/<owner>/<repo>` -> where the raw files of one commit are. */
const rawBase = ({ url, commit }: Attribution["source"]): string | null => {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)\/?$/.exec(url)
  return match === null ? null : `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${commit}`
}

const markdownHeader = /<!--\s*(Copyright [^\n]*?)[ \t]*\n[ \t]*SPDX-License-Identifier:[ \t]*([A-Za-z0-9.+-]+)/
const sourceHeader = /^\/\/ (Copyright [^\n]*?)[ \t]*\n\/\/ SPDX-License-Identifier:[ \t]*([A-Za-z0-9.+-]+)/

/** The licence header of an upstream file: a comment in Markdown, the first lines of source. */
const pageHeader = (path: string, text: string): { readonly copyright: string; readonly license: string } | null => {
  const match = (path.endsWith(".md") ? markdownHeader : sourceHeader).exec(text)
  return match === null ? null : { copyright: match[1] ?? "", license: match[2] ?? "" }
}

/** The programs of an upstream page, with hidden-line markers removed as in our blocks. */
const pageBlocks = (text: string, technology: Technology): ReadonlyArray<string> => {
  const found: Array<string> = []
  const visit = (node: ReturnType<typeof fromMarkdown> | ReturnType<typeof fromMarkdown>["children"][number]) => {
    if (node.type === "code" && technology.fence.languages.includes(node.lang?.split(",")[0] ?? "")) {
      // Upstream flags we do not know must not hide a block, so only the language is passed on.
      const parsed = technology.fence.parse(node.lang?.split(",")[0] ?? "", node.value)
      if (Result.isSuccess(parsed)) found.push(...parsed.success.block.files.map((file) => file.source))
    }
    if ("children" in node) node.children.forEach(visit)
  }
  visit(fromMarkdown(text))
  return found
}

const sameLines = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => a.join("\n") === b.join("\n")

interface Page {
  readonly url: string
  readonly text: string
}

export const checkUpstream = (course: UpstreamCourse): Effect.Effect<UpstreamReport, never, UpstreamFetch> =>
  Effect.gen(function* () {
    const { attribution, technology } = course
    const { title } = attribution.source
    const problems: Array<ContentProblem> = []
    const diffs: Array<string> = []
    const report = (at: Location, message: string): void => {
      problems.push(error(at, message))
    }
    const base = rawBase(attribution.source)
    if (base === null) {
      report({ path: course.path }, "upstream can only check a source on https://github.com/<owner>/<repo>")
      return { problems, diffs, pages: 0, blocks: 0 }
    }

    const upstream = yield* UpstreamFetch
    const cache = new Map<string, Result.Result<Page, string>>()
    const page = (path: string) =>
      Effect.gen(function* () {
        const known = cache.get(path)
        if (known !== undefined) return known
        const url = `${base}/${path}`
        const fetched = yield* Effect.result(upstream.get(url))
        const result: Result.Result<Page, string> = Result.isFailure(fetched)
          ? Result.fail(`could not fetch ${url}: ${fetched.failure.detail}`)
          : fetched.success.status === 404
            ? Result.fail(`${path} does not exist at the pinned commit: check the path`)
            : fetched.success.status === 200
              ? Result.succeed({ url, text: fetched.success.text })
              : Result.fail(`could not fetch ${url}: HTTP ${fetched.success.status}`)
        cache.set(path, result)
        return result
      })

    const checkEntry = (entry: AdaptedFrom, at: Location) =>
      Effect.gen(function* () {
        const found = yield* page(entry.path)
        if (Result.isFailure(found)) return report(at, found.failure)
        const header = pageHeader(entry.path, found.success.text)
        if (header === null) {
          // The upstream README rule: documentation under one licence, source files under another.
          const expected = entry.path.endsWith(".md") ? attribution.prose : attribution.code
          if (entry.license !== expected) {
            report(at, `${entry.path} has no header, so the README applies: license must be ${expected}`)
          }
          return
        }
        if (entry.copyright !== header.copyright) {
          report(at, `${entry.path} says "${header.copyright}": copy that into copyright`)
        }
        if (entry.license !== header.license) {
          report(at, `${entry.path} is ${header.license}, not ${entry.license}: fix license`)
        }
      })

    let blocks = 0
    const checkCode = (unit: CodeUnit) =>
      Effect.gen(function* () {
        const ours = readHeader(unit.source, title)
        if (ours._tag !== "Upstream" || ours.notice === null) return
        blocks++
        const { kind, path } = ours.notice
        const found = yield* page(path)
        if (Result.isFailure(found)) return report(unit.location, found.failure)
        const isPage = path.endsWith(".md")
        const candidates = (isPage ? pageBlocks(found.success.text, technology) : [found.success.text]).flatMap(
          (source) => {
            const header = readHeader(source, title)
            return header._tag === "Upstream" ? [header] : []
          },
        )
        if (candidates.length === 0) {
          return report(unit.location, `${path} has no code with an upstream header: check the notice's path`)
        }
        const sameHeader = candidates.filter((candidate) => sameLines(candidate.header, ours.header))
        if (sameHeader.length === 0) {
          return report(unit.location, `the licence header differs from the one in ${path}: copy it exactly`)
        }
        if (sameHeader.some((candidate) => candidate.body === ours.body)) {
          if (kind === "Modified") {
            report(unit.location, `this code is byte-equal to ${path}: the notice must say "Unmodified"`)
          }
          return
        }
        if (kind === "Unmodified") {
          const included = sameHeader.some((candidate) => candidate.body.includes("{{#include"))
          const hint = included ? "; that page includes a source file, so cite the .rs file instead" : ""
          report(unit.location, `the notice says Unmodified, but this differs from ${path}${hint}`)
        }
        const [closest] = sameHeader
          .map((candidate) => diffLines(candidate.body, ours.body))
          .sort((a, b) => a.changes - b.changes)
        const where = `${unit.location.path}:${unit.location.line ?? 1}`
        if (closest !== undefined) diffs.push(`--- ${path}\n+++ ${where}\n${closest.text}`)
      })

    for (const lesson of course.lessons) {
      for (const [index, entry] of lesson.adaptedFrom.entries()) {
        yield* checkEntry(entry, { path: lesson.path, line: lesson.entryLine(index) })
      }
      const adapted = new Set<string>(lesson.adaptedFrom.flatMap((entry) => entry.steps))
      for (const step of lesson.steps) {
        if (adapted.has(step.id)) yield* Effect.forEach(step.code, checkCode, { discard: true })
      }
    }
    return { problems, diffs, pages: cache.size, blocks }
  })
