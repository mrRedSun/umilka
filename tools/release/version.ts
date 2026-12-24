/** Versions are three numbers, and the tag is the version with a v in front. */
const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export const isVersion = (text: string): boolean => pattern.test(text)

/** Undefined for a tag that is not a release. */
export const versionOfTag = (tag: string): string | undefined =>
  tag.startsWith("v") && isVersion(tag.slice(1)) ? tag.slice(1) : undefined

export const compareVersions = (a: string, b: string): number => {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number))
  const at = [0, 1, 2].find((index) => left?.[index] !== right?.[index])
  return at === undefined ? 0 : (left?.[at] ?? 0) - (right?.[at] ?? 0)
}

/** The newest release among all tags of the repository. */
export const latestVersion = (tags: ReadonlyArray<string>): string | undefined =>
  tags
    .flatMap((tag) => versionOfTag(tag) ?? [])
    .sort(compareVersions)
    .at(-1)
