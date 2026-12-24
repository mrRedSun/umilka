/**
 * Finds entries by the words of a query. Every word has to be in the title or in the place beside it.
 * The better the match, the higher it stands: the start of the title, of a word, inside a word, the place.
 */

export interface Searchable {
  readonly title: string
  readonly place: string | null
}

export interface Group<E> {
  readonly label: string
  readonly entries: ReadonlyArray<E>
  /** Too many to list before the learner has typed something. */
  readonly onlySearched?: boolean
}

/** What to mark in a title: from, and up to but not including. */
export type Mark = readonly [from: number, to: number]

export interface Found<E> {
  readonly entry: E
  readonly marks: ReadonlyArray<Mark>
}

export interface FoundGroup<E> {
  readonly label: string
  readonly items: ReadonlyArray<Found<E>>
}

export interface Results<E> {
  readonly groups: ReadonlyArray<FoundGroup<E>>
  /** Shown or not. */
  readonly total: number
}

/** More is a longer list, not a better answer. */
export const mostShown = 50

/** One character for each, so a place in the result is the same place in the text. */
const fold = (text: string): string =>
  Array.from(text, (char) => {
    const plain = char.normalize("NFD").charAt(0).toLowerCase()
    return plain.length === char.length ? plain : char
  }).join("")

const isInWord = (text: string, index: number): boolean => /[\p{L}\p{N}]/u.test(text.charAt(index))

interface Match {
  readonly rank: number
  readonly mark: Mark | null
}

const matchWord = (word: string, title: string, place: string): Match | null => {
  let inside: Match | null = null
  for (let at = title.indexOf(word); at !== -1; at = title.indexOf(word, at + 1)) {
    const mark = [at, at + word.length] as const
    if (at === 0) return { rank: 0, mark }
    if (!isInWord(title, at - 1)) return { rank: 1, mark }
    inside ??= { rank: 2, mark }
  }
  return inside ?? (place.includes(word) ? { rank: 3, mark: null } : null)
}

/** In order and without overlap. */
const joined = (marks: ReadonlyArray<Mark>): ReadonlyArray<Mark> => {
  const apart: Array<Mark> = []
  for (const [from, to] of [...marks].sort(([a], [b]) => a - b)) {
    const last = apart.at(-1)
    if (last === undefined || from > last[1]) apart.push([from, to])
    else apart[apart.length - 1] = [last[0], Math.max(last[1], to)]
  }
  return apart
}

interface Ranked<E> extends Found<E> {
  readonly rank: number
}

const rankOf = <E extends Searchable>(entry: E, words: ReadonlyArray<string>): Ranked<E> | null => {
  const title = fold(entry.title)
  const place = fold(entry.place ?? "")
  const matches: Array<Match> = []
  for (const word of words) {
    const match = matchWord(word, title, place)
    if (match === null) return null
    matches.push(match)
  }
  return {
    entry,
    rank: matches.reduce((sum, { rank }) => sum + rank, 0),
    marks: joined(matches.flatMap(({ mark }) => (mark === null ? [] : [mark]))),
  }
}

/** Without a query everything that is not `onlySearched`, in its own order. */
export const search = <E extends Searchable>(groups: ReadonlyArray<Group<E>>, query: string): Results<E> => {
  const words = fold(query)
    .split(/\s+/)
    .filter((word) => word !== "")
  const ranked = groups
    .filter(({ onlySearched = false }) => words.length > 0 || !onlySearched)
    .map(({ label, entries }) => ({
      label,
      items: entries
        .flatMap((entry) => rankOf(entry, words) ?? [])
        // Equals stay in their order.
        .sort((a, b) => a.rank - b.rank),
    }))
    .filter(({ items }) => items.length > 0)
    .sort((a, b) => (a.items[0]?.rank ?? 0) - (b.items[0]?.rank ?? 0))

  let room = mostShown
  const shown = ranked.flatMap(({ label, items }) => {
    const fitting = items.slice(0, room)
    room -= fitting.length
    return fitting.length === 0 ? [] : [{ label, items: fitting }]
  })
  return { groups: shown, total: ranked.reduce((sum, { items }) => sum + items.length, 0) }
}
