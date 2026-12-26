/** Text as it is compared when somebody looks for something: without case and accents. */

/** One character for each, so a place in the result is the same place in the text. */
export const fold = (text: string): string =>
  Array.from(text, (char) => {
    const plain = char.normalize("NFD").charAt(0).toLowerCase()
    return plain.length === char.length ? plain : char
  }).join("")

/** The words of a query, folded. Each of them has to be found. */
export const wordsOf = (query: string): ReadonlyArray<string> =>
  fold(query)
    .split(/\s+/)
    .filter((word) => word !== "")
