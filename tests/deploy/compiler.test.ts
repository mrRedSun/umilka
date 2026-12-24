/** Which compile services the production app takes. */
import { afterEach, expect, inject, it } from "vitest"
import { makeStack, type Stack } from "./stack.ts"
import { names } from "./tls.ts"

let stack: Stack | undefined
afterEach(() => stack?.remove())

it("does not start with a compiler whose jail is not nsjail", async () => {
  stack = makeStack()
  stack.configure({ COMPILER_URL: `https://${names.devCompiler}`, COMPILER_TOKEN: inject("surroundings").tokens.dev })
  await expect(stack.up()).rejects.toThrow("cannot start: the compile sandbox uses the dev jail")
})
