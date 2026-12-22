/**
 * Consecutive fences with one `group` become one program with several files (Modules lesson).
 * Grouping is the same for every technology; reading one fence is the technology's business.
 */
import type { CodeBlock, Fence, SourcePolicy } from "@workspace/domain"
import { sourcePolicyProblems } from "./source-policy.ts"

export interface LocatedFence extends Fence {
  readonly line: number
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
  return { line: first.line, block: { ...first.block, files } }
}

/**
 * Makes a collector for one document. It takes each list of sibling blocks and returns it with
 * every grouped run replaced by one block.
 */
export const fenceGrouper = (policy: SourcePolicy, refuse: Refuse) => {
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
