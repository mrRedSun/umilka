/**
 * `content upstream`: compares attribution with the pinned upstream commit. It reads only; a
 * person still judges whether a "Modified" notice says what changed, using the printed diff.
 */
import type { AdaptedFrom, Attribution, ContentProblem, Technology } from "@workspace/domain"
import { Clock, Context, Duration, Effect, Layer, Result, Schedule, Schema } from "effect"
import { fromMarkdown } from "mdast-util-from-markdown"
import { diffLines } from "./diff.ts"
import { readHeader } from "./header.ts"
import { error, type Location } from "./problem.ts"
import type { CodeUnit, LessonAttribution } from "./rules/licence.ts"

/** A request that got no page. Only "no-answer" can pass by itself. */
export class UpstreamUnreachable extends Schema.TaggedError<UpstreamUnreachable>()("UpstreamUnreachable", {
  reason: Schema.Literals(["no-answer", "too-large"]),
  detail: Schema.String,
}) {}

/** GET of one public file. */
export class UpstreamFetch extends Context.Service<
  UpstreamFetch,
  {
    readonly get: (url: string) => Effect.Effect<
      {
        readonly status: number
        readonly text: string
        /** The `Retry-After` header, when there is one. */
        readonly retryAfter?: string
      },
      UpstreamUnreachable
    >
  }
>()("content/UpstreamFetch") {}

const maxBytes = 1024 * 1024

export const UpstreamFetchLive = Layer.succeed(
  UpstreamFetch,
  UpstreamFetch.of({
    get: (url) =>
      Effect.tryPromise({
        try: async (signal) => {
          // A redirect is not followed: it is returned as its status, an answer that will not change.
          const response = await fetch(url, { redirect: "manual", signal })
          const retryAfter = response.headers.get("retry-after")
          const text = await response.text()
          return { status: response.status, text, ...(retryAfter === null ? {} : { retryAfter }) }
        },
        catch: (cause) => {
          const { message, cause: inner } = cause instanceof Error ? cause : new Error(String(cause))
          const detail = inner instanceof Error ? `${message} (${inner.message})` : message
          return new UpstreamUnreachable({ reason: "no-answer", detail })
        },
      }).pipe(
        Effect.filterOrFail(
          ({ text }) => text.length <= maxBytes,
          () => new UpstreamUnreachable({ reason: "too-large", detail: "the response is larger than 1 MiB" }),
        ),
      ),
  }),
)

// The rule of `download` in tools/notices/files.ts, which this package may not import.
/** Answers that can pass by themselves. */
const passing: ReadonlySet<number> = new Set([429, 500, 502, 503, 504])
/** For how long, from the first request that failed so, one run asks again. */
const patience = 60_000
const timeLimit = Duration.seconds(20)

class Passing extends Schema.TaggedError<Passing>()("Passing", {
  why: Schema.String,
  retryAfter: Schema.optionalKey(Schema.String),
}) {}

/** The server stayed down until the patience of the run was over. */
class UpstreamDown extends Schema.TaggedError<UpstreamDown>()("UpstreamDown", { detail: Schema.String }) {}

/** A `Retry-After` header, seconds or a date, in milliseconds from `now`. */
const asked = (header: string | undefined, now: number): number => {
  if (header === undefined) return 0
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * `UpstreamFetch` with a time limit, asking again after what can pass. Make one for each run: all its
 * requests share the minute.
 */
export const patientFetch = Effect.gen(function* () {
  const upstream = yield* UpstreamFetch
  let deadline: number | undefined

  const ask = (url: string) =>
    upstream.get(url).pipe(
      Effect.timeoutOrElse({
        duration: timeLimit,
        orElse: () =>
          Effect.fail(
            new UpstreamUnreachable({
              reason: "no-answer",
              detail: `no answer for ${Duration.toSeconds(timeLimit)} s`,
            }),
          ),
      }),
      Effect.catchTag("UpstreamUnreachable", (failure): Effect.Effect<never, Passing | UpstreamUnreachable> => {
        switch (failure.reason) {
          case "no-answer":
            return Effect.fail(new Passing({ why: failure.detail }))
          case "too-large":
            return Effect.fail(failure)
        }
      }),
      Effect.flatMap((answer) => {
        const { status, retryAfter } = answer
        return passing.has(status)
          ? Effect.fail(new Passing({ why: `HTTP ${status}`, ...(retryAfter === undefined ? {} : { retryAfter }) }))
          : Effect.succeed(answer)
      }),
    )

  const pauses = Schedule.exponential("1 second").pipe(
    Schedule.setInputType<Passing | UpstreamUnreachable>(),
    Schedule.modifyDelay(({ duration, input, now }) => {
      const own = Math.min(Duration.toMillis(duration), 15_000)
      const wanted = input._tag === "Passing" ? asked(input.retryAfter, now) : 0
      // A server that asks for more time than is left gets our own pauses.
      return Effect.succeed(deadline !== undefined && now + wanted <= deadline ? Math.max(own, wanted) : own)
    }),
    Schedule.while(
      ({ duration, input, now }) =>
        input._tag === "Passing" && deadline !== undefined && now + Duration.toMillis(duration) <= deadline,
    ),
  )

  return (url: string) =>
    Effect.gen(function* () {
      let tries = 0
      return yield* Effect.gen(function* () {
        const sent = yield* Clock.currentTimeMillis
        tries++
        return yield* ask(url).pipe(
          Effect.tapErrorTag("Passing", () => Effect.sync(() => (deadline ??= sent + patience))),
        )
      }).pipe(
        Effect.retry(pauses),
        Effect.catchTag("Passing", ({ why }) => {
          const count = `${tries} ${tries === 1 ? "try" : "tries"}`
          return Effect.fail(new UpstreamDown({ detail: `could not fetch ${url}: ${why}, after ${count}` }))
        }),
      )
    })
})

export type PatientFetch = Effect.Success<typeof patientFetch>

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
  /** The server stayed down, so the rest is unchecked and no further course need be asked about. */
  readonly gaveUp: boolean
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

export const checkUpstream = (course: UpstreamCourse, get: PatientFetch): Effect.Effect<UpstreamReport> =>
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
      return { problems, diffs, pages: 0, blocks: 0, gaveUp: false }
    }

    const cache = new Map<string, Result.Result<Page, string>>()
    const page = (path: string) =>
      Effect.gen(function* () {
        const known = cache.get(path)
        if (known !== undefined) return known
        const url = `${base}/${path}`
        // A server that stayed down is not a finding about this page: it ends the whole check.
        const fetched = yield* get(url).pipe(
          Effect.map(Result.succeed),
          Effect.catchTag("UpstreamUnreachable", (failure) => Effect.succeed(Result.fail(failure))),
        )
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

    const gaveUp = yield* Effect.gen(function* () {
      for (const lesson of course.lessons) {
        for (const [index, entry] of lesson.adaptedFrom.entries()) {
          yield* checkEntry(entry, { path: lesson.path, line: lesson.entryLine(index) })
        }
        const adapted = new Set<string>(lesson.adaptedFrom.flatMap((entry) => entry.steps))
        for (const step of lesson.steps) {
          if (adapted.has(step.id)) yield* Effect.forEach(step.code, checkCode, { discard: true })
        }
      }
      return false
    }).pipe(
      Effect.catchTag("UpstreamDown", ({ detail }) => {
        report({ path: course.path }, `${detail}; gave up, so not everything was checked`)
        return Effect.succeed(true)
      }),
    )
    return { problems, diffs, pages: cache.size, blocks, gaveUp }
  })
