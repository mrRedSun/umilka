/**
 * Rust code fences (docs/COURSE-FORMAT.md, "Code fences"). The flags are mdbook's, so blocks
 * from Comprehensive Rust port unchanged.
 */
import { type CodeBlock, type Expectation, type Fence, FilePath, TechnologyId } from "@workspace/domain"
import { Result, Schema } from "effect"

interface Flags {
  editable: boolean
  runnable: boolean
  showWarnings: boolean
  expect: Expectation | null
  group: string | null
  file: string | null
}

const errorCode = /^E[0-9]{4}$/
const groupId = /^[a-z][a-z0-9-]*$/
const isFilePath = Schema.is(FilePath)

/** Applies one flag, or says why it cannot be applied. */
const applyFlag = (flags: Flags, flag: string): string | null => {
  const equals = flag.indexOf("=")
  const name = equals < 0 ? flag : flag.slice(0, equals)
  const value = equals < 0 ? null : flag.slice(equals + 1)
  const expect = (expectation: Expectation): string | null => {
    if (flags.expect !== null) return "a block cannot expect two outcomes: keep compile_fail or should_panic"
    flags.expect = expectation
    return null
  }

  if (name === "compile_fail") {
    if (value !== null && !errorCode.test(value)) {
      return `"${value}" is not a compiler error code: write compile_fail=E0382`
    }
    return expect({ _tag: "CompileFails", code: value })
  }
  if (name === "group" || name === "file") {
    if (value === null || value === "") return `${name} needs a value: write ${name}=...`
    if (name === "group" && !groupId.test(value)) return `group "${value}" must be kebab-case, such as garden`
    flags[name] = value
    return null
  }
  if (value === null) {
    switch (name) {
      case "editable":
        flags.editable = true
        return null
      case "should_panic":
        return expect({ _tag: "Panics" })
      case "warnunused":
        flags.showWarnings = true
        return null
      case "ignore":
      case "noplayground":
        flags.runnable = false
        return null
    }
  }
  return `unknown flag "${flag}": use editable, compile_fail[=E0000], should_panic, warnunused, ignore, noplayground, group=, file= or name=`
}

/**
 * mdbook's hidden lines: `# ` or a lone `#`, after any indentation, is compiled and recorded in
 * `hidden` (skipped by text links and small code pictures; only a leading licence comment opens
 * folded in the editor). `##` is how a line starts with `#`.
 */
const hiddenLines = (body: string) => {
  const hidden: Array<[number, number]> = []
  const lines = body.split("\n").map((line, index) => {
    const match = /^(\s*)#(.*)$/.exec(line)
    if (match === null) return line
    const [, indent = "", rest = ""] = match
    if (rest.startsWith("#")) return `${indent}${rest}`
    if (rest !== "" && !rest.startsWith(" ")) return line
    const number = index + 1
    const last = hidden.at(-1)
    if (last !== undefined && last[1] === number - 1) last[1] = number
    else hidden.push([number, number])
    return rest === "" ? "" : `${indent}${rest.slice(1)}`
  })
  return { source: lines.join("\n"), hidden }
}

export const parseFence = (info: string, body: string): Result.Result<Fence, string> => {
  const [language, ...names] = info.split(/[,\s]+/).filter((part) => part !== "")
  if (language !== "rust") return Result.fail(`"${info}" is not a Rust fence`)

  const flags: Flags = {
    editable: false,
    runnable: true,
    showWarnings: false,
    expect: null,
    group: null,
    file: null,
  }
  for (const [index, name] of names.entries()) {
    if (names.indexOf(name) !== index) return Result.fail(`the flag "${name}" is given twice: remove one`)
    const problem = applyFlag(flags, name)
    if (problem !== null) return Result.fail(problem)
  }
  if (flags.editable && !flags.runnable) {
    return Result.fail("an ignored block is static, so it cannot be editable: remove editable or ignore")
  }
  if (flags.file !== null && flags.group === null) {
    return Result.fail("file= names a file of a multi-file program: add group=, or remove file=")
  }
  const file = flags.file ?? "main.rs"
  if (!isFilePath(file)) return Result.fail(`"${file}" is not a source path: use snake_case, such as garden.rs`)

  // A block scalar in YAML ends with a newline; a Markdown fence does not. Both mean the same.
  const { source, hidden } = hiddenLines(body.replace(/\n$/, ""))
  if (source.trim() === "") return Result.fail("this code block is empty: add code or remove it")

  const block: CodeBlock = {
    _tag: "Code",
    technology: TechnologyId.make("rust"),
    files: [{ path: file, source, hidden }],
    editable: flags.editable,
    runnable: flags.runnable,
    expect: flags.expect ?? { _tag: "Runs" },
    showWarnings: flags.showWarnings,
  }
  return Result.succeed({ block, group: flags.group })
}
