/**
 * Compiler output about hidden checks, in words. rustc quotes the code it complains about, and
 * its messages name that code's types and values, so nothing it says about a hidden check's file
 * is passed on. The error code says what sort of mistake it is, and that is worth telling.
 */
import { type CheckHarness, type Diagnostic, FilePath } from "@workspace/domain"
import { Schema } from "effect"

const signature = "a function's parameters or return type are not what the task asks for"

/** What each family of errors means when the code that fails is a caller the learner cannot see. */
const causes: ReadonlyArray<readonly [codes: ReadonlyArray<string>, cause: string]> = [
  // Wrong arguments, mismatched types, and what a wrong return type breaks further on.
  [["E0061", "E0308", "E0277", "E0369", "E0600", "E0604", "E0605", "E0606", "E0607", "E0282", "E0283"], signature],
  [["E0107", "E0106", "E0373", "E0382", "E0499", "E0502", "E0505", "E0506", "E0507", "E0515", "E0597"], signature],
  [
    ["E0425", "E0423", "E0432", "E0433", "E0412", "E0405", "E0531", "E0532", "E0574"],
    "a name it needs is missing. Keep the names from the starter code",
  ],
  [["E0599", "E0609", "E0610", "E0560", "E0063", "E0026", "E0027"], "a type is missing a field or a method it needs"],
  [["E0603", "E0616", "E0624", "E0451"], "something it needs is private"],
]

const missingFunction = /^cannot find (?:function|value|type|struct, variant or union type) `(\w+)` in this scope/

const isFilePath = Schema.is(FilePath)

/** The first place of the learner's own that the compiler points at, such as "function defined here". */
const ownPlace = (rendered: string, own: ReadonlySet<string>) => {
  for (const [, file = "", line, column] of rendered.matchAll(/(?:-->|:::) (\S+?):(\d+):(\d+)/g)) {
    if (own.has(file) && isFilePath(file)) return { file, line: Number(line), column: Number(column) }
  }
  return {}
}

const inWords = (diagnostic: Diagnostic, starter: Readonly<Record<string, string>>): Diagnostic => {
  const missing = missingFunction.exec(diagnostic.message)?.[1]
  const given =
    missing !== undefined && Object.values(starter).some((text) => new RegExp(`\\b${missing}\\b`).test(text))
  const cause = causes.find(([codes]) => codes.includes(diagnostic.code ?? ""))?.[1]
  return {
    severity: "error",
    message: given
      ? `A hidden check uses \`${missing}\`, which your code no longer has. Keep the names from the starter code.`
      : cause === undefined
        ? "A hidden check does not compile together with your code. Compare your names, parameters and return types with the task."
        : `A hidden check cannot use your code: ${cause}.`,
    rendered: "",
    ...ownPlace(diagnostic.rendered, new Set(Object.keys(starter))),
  }
}

/**
 * A diagnostic is about a hidden check when its place or its text names the check's file, or the
 * module that lists the checks: rustc names the file of every line it quotes. When the learner's
 * own code has errors too, those are the ones to fix first, so the hidden ones are left out.
 */
export const withoutHiddenChecks: CheckHarness["withoutHiddenChecks"] = (diagnostics, { hidden, starter }) => {
  const secret = ["__harness", ...hidden.map((id) => `checks/${id}.rs`)]
  const isSecret = ({ file, message, rendered }: Diagnostic) =>
    secret.some((name) => file?.startsWith(name) || message.includes(name) || rendered.includes(name))

  const open = diagnostics.filter((diagnostic) => !isSecret(diagnostic))
  if (open.some(({ severity }) => severity === "error")) return open

  const words = new Map(
    diagnostics
      .filter((diagnostic) => isSecret(diagnostic) && diagnostic.severity === "error")
      .map((diagnostic) => inWords(diagnostic, starter))
      .map((diagnostic) => [`${diagnostic.message} ${diagnostic.line}`, diagnostic]),
  )
  return [...words.values(), ...open]
}
