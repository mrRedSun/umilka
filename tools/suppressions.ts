/**
 * Biome refuses a `biome-ignore` that has no reason or suppresses nothing. These are the ways past it: one
 * comment for a whole file or for every rule, and what silences the compiler.
 */
const refused: ReadonlyArray<readonly [comment: RegExp, words: string]> = [
  [/biome-ignore-(?:all|start)\b/, "suppress the one line it is about"],
  [/biome-ignore\s+lint(?:\/\w+)?\s*:/, "name the one rule: biome-ignore lint/<group>/<rule>: <reason>"],
  [/@ts-(?:ignore|nocheck)\b/, "use @ts-expect-error with a reason, which fails once it is not needed"],
  [/@ts-expect-error\W*$/, "write the reason after it"],
]

/** One line for each comment that is refused. */
export const badSuppressions = (path: string, text: string): ReadonlyArray<string> =>
  text
    .split("\n")
    .flatMap((line, index) =>
      refused.filter(([comment]) => comment.test(line)).map(([, words]) => `${path}:${index + 1}: ${words}`),
    )
