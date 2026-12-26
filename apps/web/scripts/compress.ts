/**
 * The last step of the build: writes each file that server/http.ts sends compressed a second time, as `<name>.br`.
 * So a server that starts has nothing to compress, and neither has each of the hundreds that the tests start.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { brotliCompressSync, constants } from "node:zlib"
import { compressible } from "../server/http.ts"

export const compressIn = (directory: string): void => {
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !compressible.has(extname(entry.name))) continue
    const path = join(entry.parentPath, entry.name)
    const params = { [constants.BROTLI_PARAM_QUALITY]: 9 }
    writeFileSync(`${path}.br`, brotliCompressSync(readFileSync(path), { params }))
  }
}

if (import.meta.main) compressIn(fileURLToPath(new URL("../dist/client", import.meta.url)))
