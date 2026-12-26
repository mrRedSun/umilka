/**
 * The push of the images that are about to be published. RELEASE_IMAGES names the directory with their archives, and
 * they have VERSION and REVISION. publish.test.ts needs none of this, and CI runs it while these are being built.
 */
import { describe, it } from "vitest"
import { expectEveryTag } from "./registries.ts"

const { RELEASE_IMAGES: archives = "", VERSION: version = "", REVISION: commit = "" } = process.env

describe("a release", () => {
  it.skipIf(archives === "")("of the finished images has every tag", () =>
    expectEveryTag({ archives, version, commit }),
  )
})
