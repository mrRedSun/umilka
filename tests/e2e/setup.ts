import { build } from "../../tools/dev-stack.ts"
import { catalogDir } from "./app.ts"

/** Once per run. The files then start their own copies. */
export const setup = () => build(catalogDir)
