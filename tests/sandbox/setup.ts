/** Builds the image once, and at the end fails if any container, network or volume of ours is left. */
import { buildImage, docker, projectPrefix } from "../support/sandbox.ts"

const leftovers = async (): Promise<ReadonlyArray<string>> => {
  const ours = ["--filter", `name=${projectPrefix}`]
  const lists = [
    docker(["ps", "--all", "--quiet", ...ours]),
    docker(["network", "ls", "--quiet", ...ours]),
    docker(["volume", "ls", "--quiet", ...ours]),
  ]
  return (await Promise.all(lists)).flatMap((ids) => ids.split("\n").filter(Boolean))
}

export default async () => {
  const before = await leftovers()
  await buildImage()
  return async () => {
    const left = (await leftovers()).filter((id) => !before.includes(id))
    if (left.length > 0) throw new Error(`the tests left Docker objects behind: ${left.join(", ")}`)
  }
}
