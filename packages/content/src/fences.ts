/**
 * Consecutive fences with one `group` become one program with several files (Modules lesson).
 * Grouping is the same for every technology; reading one fence is the technology's business.
 */
import { BlockName, type CodeBlock, type Fence, type SourcePolicy, sourcePolicyProblems } from "@workspace/domain"
import { Result, Schema } from "effect"

export interface LocatedFence extends Fence {
  readonly line: number
}

const isName = Schema.is(BlockName)

/**
 * Takes `name=` out of an info string, before the technology reads the rest: a name means the same
 * in every language.
 */
export const takeName = (
  info: string,
): Result.Result<{ readonly info: string; readonly name: string | null }, string> => {
  const flag = /[,\s]+name=([^,\s]*)/g
  const [name, other] = [...info.matchAll(flag)].map((match) => match[1] ?? "")
  if (name === undefined) return Result.succeed({ info, name: null })
  if (other !== undefined) return Result.fail("this code block has two names: keep one name=")
  if (!isName(name)) return Result.fail(`the name "${name}" must be kebab-case, such as name=overflow`)
  return Result.succeed({ info: info.replace(flag, ""), name })
}

export interface LocatedBlock {
  readonly line: number
  readonly block: CodeBlock
}

type Refuse = (message: string, line: number) => void

const flags = ({ editable, runnable, expect, showWarnings }: CodeBlock) =>
  JSON.stringify([editable, runnable, expect, showWarnings])

const checkPolicy = (policy: SourcePolicy, { block, line }: LocatedBlock, refuse: Refuse) => {
  const files = Object.fromEntries(block.files.map((file) => [file.path, file.source]))
  for (const problem of sourcePolicyProblems(policy, files)) refuse(problem, line)
}

/** One run of adjacent fences sharing a group. */
const merge = (run: readonly [LocatedFence, ...Array<LocatedFence>], policy: SourcePolicy, refuse: Refuse) => {
  const [first, ...rest] = run
  const [head, ...tail] = first.block.files
  const files: [typeof head, ...Array<typeof head>] = [head, ...tail]
  const paths = new Set(files.map((file) => file.path))
  for (const { block, line } of run) {
    if (block.name !== undefined) {
      refuse(`group "${first.group}" is already the name of this program: remove name=`, line)
    }
  }
  for (const { block, line } of rest) {
    if (flags(block) !== flags(first.block)) {
      refuse(`every fence of group "${first.group}" needs the same flags as its first one`, line)
    }
    for (const file of block.files) {
      if (paths.has(file.path)) {
        refuse(`group "${first.group}" has ${file.path} twice: give each fence its own file=`, line)
      } else {
        paths.add(file.path)
        files.push(file)
      }
    }
  }
  if (!paths.has(policy.entry)) {
    refuse(`group "${first.group}" needs a ${policy.entry}: add a fence without file=`, first.line)
  }
  return { line: first.line, block: { ...first.block, files, ...(first.group === null ? {} : { name: first.group }) } }
}

/**
 * Makes a collector for one document. It takes each list of sibling blocks and returns it with
 * every grouped run replaced by one block.
 */
export const fenceGrouper = (policy: SourcePolicy, refuse: Refuse) => {
  /** Group names and block names: a link uses either. */
  const seen = new Set<string>()
  return <Other>(
    siblings: ReadonlyArray<{ readonly fence: LocatedFence } | { readonly other: Other }>,
  ): ReadonlyArray<LocatedBlock | { readonly other: Other }> => {
    const grouped: Array<LocatedBlock | { readonly other: Other }> = []
    for (let index = 0; index < siblings.length; index++) {
      const sibling = siblings[index]
      if (sibling === undefined) continue
      if ("other" in sibling) {
        grouped.push(sibling)
        continue
      }
      const { group, line } = sibling.fence
      const { name } = sibling.fence.block
      if (group === null && name !== undefined) {
        if (seen.has(name)) refuse(`the name "${name}" is already used above: give each code block its own`, line)
        seen.add(name)
      }
      const run: [LocatedFence, ...Array<LocatedFence>] = [sibling.fence]
      if (group !== null) {
        if (seen.has(group)) {
          refuse(`group "${group}" is already used above: keep its fences together or rename this group`, line)
        }
        seen.add(group)
        for (let next = siblings[index + 1]; next !== undefined && "fence" in next; next = siblings[index + 1]) {
          if (next.fence.group !== group) break
          run.push(next.fence)
          index++
        }
      }
      const block = group === null ? { line, block: sibling.fence.block } : merge(run, policy, refuse)
      checkPolicy(policy, block, refuse)
      grouped.push(block)
    }
    return grouped
  }
}
