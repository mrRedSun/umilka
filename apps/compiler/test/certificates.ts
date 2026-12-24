/** Certificates for these tests, made the way an operator makes them. Needs openssl. */
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll } from "vitest"

const script = fileURLToPath(new URL("../../../deploy/compiler/certificates.sh", import.meta.url))
export const certificates = (...args: ReadonlyArray<string>): string =>
  execFileSync(script, [...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

const made: Array<string> = []
// Here and not in `temporary`, because a test that is running can no longer register it.
afterAll(() => {
  for (const directory of made) rmSync(directory, { recursive: true, force: true })
})

/** A directory that is gone after the tests of the file. */
export const temporary = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "umilka-certificates-"))
  made.push(directory)
  return directory
}

/** ca.key and ca.pem of a new CA, and cert.pem and key.pem from it. */
export const makeCertificates = (...names: ReadonlyArray<string>): string => {
  const directory = temporary()
  certificates("ca", directory)
  certificates("certificate", directory, directory, ...(names.length === 0 ? ["compiler.test"] : names))
  return directory
}
