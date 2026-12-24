/** `node tools/release/load.ts <directory of archives> <tag>` gives Docker the finished images, to run them. */
import { resolve } from "node:path"
import { images } from "./registry.ts"
import { main, run, skopeo } from "./tools.ts"

await main(() => {
  const [directory, tag] = process.argv.slice(2)
  if (directory === undefined || tag === undefined) throw new Error("usage: load.ts <directory of archives> <tag>")
  const mounts = [
    "--volume",
    `${resolve(directory)}:/archives:ro`,
    "--volume",
    "/var/run/docker.sock:/var/run/docker.sock",
  ]
  for (const image of images) {
    const archive = `oci-archive:/archives/${image.slice("umilka-".length)}.tar`
    run("docker", ["run", "--rm", ...mounts, skopeo, "copy", archive, `docker-daemon:${image}:${tag}`])
    process.stdout.write(`${image}:${tag}\n`)
  }
})
