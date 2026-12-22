/** A technology's limits on a set of source files: exercise files and code blocks alike. */
import { type SourcePolicy, sourceBytes } from "@workspace/domain"

export const sourcePolicyProblems = (
  policy: SourcePolicy,
  files: Readonly<Record<string, string>>,
): ReadonlyArray<string> => {
  const paths = Object.keys(files)
  const problems = paths
    .filter((path) => !policy.allowedPath.test(path))
    .map((path) => `${path} is not an allowed source path: use snake_case names such as ${policy.entry}`)
  if (paths.length > policy.maxFiles) problems.push(`there are more than ${policy.maxFiles} files`)
  if (sourceBytes(files) > policy.maxTotalBytes) {
    problems.push(`the files are larger than ${policy.maxTotalBytes / 1024} KiB in total`)
  }
  return problems
}
