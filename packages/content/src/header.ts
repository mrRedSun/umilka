/**
 * The comment header code carries (docs/COURSE-FORMAT.md, "Code"): an upstream licence header
 * with a change notice, or the line that says the code was written here.
 */

export const originalMarker = "// Original to this course."

const spdx = "// SPDX-License-Identifier: Apache-2.0"

/** Lines 3 to 14 of the header of an upstream source file. Lines 1 and 2 name its owner and licence. */
const apacheTerms = [
  "//",
  '// Licensed under the Apache License, Version 2.0 (the "License");',
  "// you may not use this file except in compliance with the License.",
  "// You may obtain a copy of the License at",
  "//",
  "//      http://www.apache.org/licenses/LICENSE-2.0",
  "//",
  "// Unless required by applicable law or agreed to in writing, software",
  '// distributed under the License is distributed on an "AS IS" BASIS,',
  "// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.",
  "// See the License for the specific language governing permissions and",
  "// limitations under the License.",
]

export interface Notice {
  readonly kind: "Modified" | "Unmodified"
  /** Path in the upstream repository. */
  readonly path: string
}

export type CodeHeader =
  | { readonly _tag: "Original" }
  | { readonly _tag: "None" }
  | { readonly _tag: "Broken"; readonly message: string }
  | {
      readonly _tag: "Upstream"
      /** The header lines as written: two, or all fourteen. */
      readonly header: ReadonlyArray<string>
      readonly full: boolean
      readonly notice: Notice | null
      /** The code without the header, the notice and the blank lines after them. */
      readonly body: string
    }

/** The leading `//!` lines of a check file are its metadata, not part of the licence header. */
const afterMetadata = (source: string): ReadonlyArray<string> => {
  const lines = source.split("\n")
  const start = lines.findIndex((line) => !line.startsWith("//!"))
  return start < 0 ? [] : lines.slice(start)
}

const dropBlank = (lines: ReadonlyArray<string>): string => {
  const start = lines.findIndex((line) => line.trim() !== "")
  return start < 0 ? "" : lines.slice(start).join("\n").trimEnd()
}

/** The notice at `lines[0]`, and how many lines it takes. Its description may wrap. */
const readNotice = (lines: ReadonlyArray<string>, title: string) => {
  const [first = ""] = lines
  for (const kind of ["Modified", "Unmodified"] as const) {
    const start = `// ${kind} from ${title} (`
    if (!first.startsWith(start)) continue
    const rest = first.slice(start.length)
    const close = rest.indexOf(")")
    const path = rest.slice(0, Math.max(0, close))
    const after = rest.slice(close + 1)
    if (close <= 0 || !(kind === "Unmodified" ? after === "." : /^: \S/.test(after))) return null
    let length = 1
    if (kind === "Modified") while (/^\/\/(?: |$)/.test(lines[length] ?? "")) length++
    return { notice: { kind, path }, length }
  }
  return null
}

/** `title` is the upstream work's name, as change notices give it. */
export const readHeader = (source: string, title: string): CodeHeader => {
  const lines = afterMetadata(source)
  if (lines[0] === originalMarker) return { _tag: "Original" }
  if (!lines[0]?.startsWith("// Copyright ")) return { _tag: "None" }
  if (lines[1] !== spdx) return { _tag: "Broken", message: `the line after the copyright must be "${spdx}"` }

  const full = lines[2] === apacheTerms[0] && (lines[3]?.startsWith("// Licensed under") ?? false)
  if (full && !apacheTerms.every((line, index) => lines[index + 2] === line)) {
    return { _tag: "Broken", message: "the licence header is incomplete or changed: copy all fourteen lines exactly" }
  }
  const length = full ? 2 + apacheTerms.length : 2
  const found = readNotice(lines.slice(length), title)
  return {
    _tag: "Upstream",
    header: lines.slice(0, length),
    full,
    notice: found?.notice ?? null,
    body: dropBlank(lines.slice(length + (found?.length ?? 0))),
  }
}

/** Whether any line claims to come from upstream, which original code must not. */
export const claimsUpstream = (source: string, title: string): boolean =>
  source.split("\n").some((line) => {
    const text = line.trimStart()
    return (
      text.startsWith("// Copyright ") ||
      text.startsWith("// SPDX-License-Identifier:") ||
      text.startsWith(`// Modified from ${title}`) ||
      text.startsWith(`// Unmodified from ${title}`)
    )
  })
