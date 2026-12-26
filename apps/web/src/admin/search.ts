/** What the admin pages read from the address, and how they say what was found with it. */
import { plural } from "../lib/plural.ts"
import { longestFilter } from "../server/contracts.ts"

/** The router reads `q=123` as a number and `q=true` as a truth value. Here all of it is text. */
export const filterIn = (value: unknown): string | undefined => {
  if (value === undefined || (typeof value === "object" && value !== null)) return undefined
  const text = String(value).trim()
  return text === "" || text.length > longestFilter ? undefined : text
}

/** `3 users`, or `3 users match "ann".` */
export const foundWords = (total: number, one: string, many: string, asked: ReadonlyArray<string | undefined>) => {
  const filters = asked.flatMap((words) => (words === undefined ? [] : [`"${words}"`])).join(" and ")
  if (filters === "") return plural(total, one, many)
  if (total === 0) return `No ${one} matches ${filters}.`
  return `${plural(total, one, many)} ${total === 1 ? "matches" : "match"} ${filters}.`
}
