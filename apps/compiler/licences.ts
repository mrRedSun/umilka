/** The npm packages in the service's bundles, as licences.json next to dist. Part of `pnpm build`. */
import { join } from "node:path"
import { partsOfBundle, toolPart, unique } from "../../tools/notices/npm.ts"
import { writeParts } from "../../tools/notices/part.ts"

const here = import.meta.dirname
const parts = partsOfBundle(join(here, "dist.meta.json"), here)
writeParts(join(here, "licences.json"), unique([...parts, toolPart("esbuild", join(here, "package.json"))]))
