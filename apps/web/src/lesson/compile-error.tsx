/** Why code does not compile, in one sentence under the editor, and the way to the line. */
import type { Diagnostic, FilePath } from "@workspace/domain"
import { Button } from "../components/ui/button.tsx"
import { WithCode } from "../components/with-code.tsx"
import type { GoTo } from "./verbatim.tsx"

export interface ErrorAt {
  /** The compiler's own words. */
  readonly message: string
  /** Null when the error is in code the learner does not see. */
  readonly at: { readonly file: string; readonly line: number } | null
}

/** The first error, and rather one in a file that is open here. The others are often its consequences. */
export const errorIn = (diagnostics: ReadonlyArray<Diagnostic>, files: ReadonlyArray<FilePath>): ErrorAt | null => {
  const errors = diagnostics.filter(({ severity }) => severity === "error")
  for (const { message, file, line } of errors) {
    if (file !== undefined && line !== undefined && files.some((path) => path === file)) {
      return { message, at: { file, line } }
    }
  }
  const [first] = errors
  return first === undefined ? null : { message: first.message, at: null }
}

export const goToWords = ({ line }: { readonly line: number }): string => `Go to line ${line}`

/** Some of the compiler's messages have more lines, or a full stop of their own. */
const firstLine = (message: string) => message.split("\n", 1)[0]?.replace(/[.:]$/, "") ?? ""

export const CompileError = ({
  error: { message, at },
  goTo,
  isMeant = false,
}: {
  readonly error: ErrorAt
  readonly goTo: GoTo
  /** The error is what the example is there to show. */
  readonly isMeant?: boolean
}) => (
  <div className="flex flex-wrap items-center gap-x-4">
    <p className="wrap-anywhere min-w-0 font-semibold text-foreground">
      <WithCode>{`This does not compile${isMeant ? ", on purpose" : ""}: ${firstLine(message)}.`}</WithCode>
    </p>
    {at !== null && (
      <Button variant="quiet" size="inline" onClick={() => goTo(at.file, at.line)}>
        {goToWords(at)}
      </Button>
    )}
  </div>
)
