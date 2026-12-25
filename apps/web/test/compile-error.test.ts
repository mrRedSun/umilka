import { type Diagnostic, FilePath } from "@workspace/domain"
import { expect, it } from "vitest"
import { errorIn } from "../src/lesson/compile-error.tsx"

const files = [FilePath.make("main.rs")]
const said = (
  message: string,
  file?: string,
  line?: number,
  severity: Diagnostic["severity"] = "error",
): Diagnostic => ({
  ...{ severity, message, rendered: message },
  ...(file === undefined ? {} : { file: FilePath.make(file) }),
  ...(line === undefined ? {} : { line }),
})

it("the sentence under the editor is about the first error the learner can go to", () => {
  const hidden = said("cannot find function `fib` in this scope", "checks/small.rs", 3)
  const own = said("mismatched types", "main.rs", 7)
  expect(errorIn([said("unused variable", "main.rs", 1, "warning"), hidden, own], files)).toEqual({
    message: "mismatched types",
    at: { file: "main.rs", line: 7 },
  })
  // Without one it says what is wrong and leads nowhere.
  expect(errorIn([hidden, said("aborting")], files)).toEqual({ message: hidden.message, at: null })
  expect(errorIn([said("unused variable", "main.rs", 1, "warning")], files)).toBeNull()
})
