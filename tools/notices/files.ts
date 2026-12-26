/** Reading the trees that hold licence files, and fetching what a pinned version names. */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** Every file and link below `root`, relative to it, without what matches `skip`. Does not follow links. */
export const filesBelow = (root: string, directory = "", skip?: RegExp): ReadonlyArray<string> =>
  readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`
    if (skip?.test(path)) return []
    return entry.isDirectory() ? filesBelow(root, path, skip) : [path]
  })

const licenceName = /^(?:.*[-._])?(?:licen[cs]es?|copying|copyright|unlicense)(?:[-._].*)?$/i
const codeName = /\.(?:[cm]?[jt]s|cc?|h|pm|py|json|map|html)$/i
export const isLicenceFile = (path: string): boolean => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  return licenceName.test(name) && !codeName.test(name)
}

/** The licence files directly in one directory, by name. */
export const licencesIn = (directory: string): ReadonlyArray<readonly [name: string, text: string]> =>
  existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => isLicenceFile(name) && lstatSync(join(directory, name)).isFile())
        .sort()
        .map((name) => [name, readFileSync(join(directory, name), "utf8")] as const)
    : []

export interface Network {
  readonly fetch: (url: string, options: { readonly signal: AbortSignal }) => Promise<Response>
  /** Milliseconds since 1970. */
  readonly now: () => number
  readonly sleep: (ms: number) => Promise<void>
}

const network: Network = {
  fetch,
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Answers that can pass by themselves. */
const passing = new Set([429, 500, 502, 503, 504])
/** For how long after the first failure it asks again. */
const patience = 60_000
/** A request may be silent this long, and take `longest` in all: some archives are large. */
const silence = 30_000
const longest = 120_000

type Answer =
  | { readonly kind: "data"; readonly data: Buffer }
  | { readonly kind: "failed"; readonly why: string; readonly again: boolean; readonly after: string | null }

const ask = async (url: string, from: Network): Promise<Answer> => {
  const quiet = new AbortController()
  const timer = setTimeout(() => quiet.abort(new Error(`no answer for ${silence / 1000} s`)), silence)
  try {
    const response = await from.fetch(url, { signal: AbortSignal.any([quiet.signal, AbortSignal.timeout(longest)]) })
    if (!response.ok) {
      await response.body?.cancel()
      const { status, headers } = response
      return { kind: "failed", why: `${status}`, again: passing.has(status), after: headers.get("retry-after") }
    }
    const pieces: Uint8Array[] = []
    for await (const piece of response.body ?? []) {
      timer.refresh()
      pieces.push(piece)
    }
    return { kind: "data", data: Buffer.concat(pieces) }
  } catch (error) {
    const { message, cause } = error instanceof Error ? error : new Error(String(error))
    const why = cause instanceof Error ? `${message} (${cause.message})` : message
    return { kind: "failed", why, again: true, after: null }
  } finally {
    clearTimeout(timer)
  }
}

/** A `Retry-After` header, seconds or a date, in milliseconds from `now`. */
const asked = (header: string | null, now: number): number => {
  if (header === null) return 0
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * The bytes at `url`. A server that is down for a minute must not fail an image build: after an answer
 * that can pass it asks again, with growing pauses. It throws when it gets no data.
 */
export const download = async (url: string, from: Network = network): Promise<Buffer> => {
  let deadline: number | undefined
  for (let tries = 1; ; tries++) {
    const answer = await ask(url, from)
    if (answer.kind === "data") return answer.data
    const now = from.now()
    deadline ??= now + patience
    const own = Math.min(1000 * 2 ** (tries - 1), 15_000)
    const wanted = asked(answer.after, now)
    // A server that asks for more time than is left gets our own pauses.
    const pause = now + wanted <= deadline ? Math.max(own, wanted) : own
    if (!answer.again || now + pause > deadline)
      throw new Error(`cannot fetch ${url}: ${answer.why}, after ${tries} ${tries === 1 ? "try" : "tries"}`)
    await from.sleep(pause)
  }
}

export const downloadText = async (url: string): Promise<string> => (await download(url)).toString("utf8")

/** One file of a GitHub repository at a commit or tag. */
export const fromGitHub = (repository: string, at: string, path: string): Promise<string> =>
  downloadText(`https://raw.githubusercontent.com/${repository}/${at}/${path}`)
