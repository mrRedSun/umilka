/** Pure ordering and cycling of an exercise's files. */
import type { FilePath, SourceFiles } from "@workspace/domain"
import { isPressed, type Keyboard, type Press } from "../lib/keyboard.ts"

export type FileDirection = "next" | "previous"

/** The starter's order, with the files to work on first: editable ones before read-only ones. */
export const orderFiles = (
  starter: SourceFiles,
  readonly: ReadonlyArray<FilePath>,
): readonly [FilePath, ...Array<FilePath>] => {
  const paths = Object.keys(starter).filter((path): path is FilePath => path in starter)
  const locked = (path: FilePath) => readonly.includes(path)
  const [first, ...rest] = [...paths.filter((path) => !locked(path)), ...paths.filter(locked)]
  if (first === undefined) throw new Error("an exercise has at least one file")
  return [first, ...rest]
}

/** The next or previous file, wrapping around the ends, or null when there is nothing to switch to. */
export const cycleFile = (
  files: ReadonlyArray<FilePath>,
  active: FilePath,
  direction: FileDirection,
): FilePath | null => {
  if (files.length < 2) return null
  const index = files.indexOf(active)
  if (index < 0) return null
  switch (direction) {
    case "next":
      return files[(index + 1) % files.length] ?? null
    case "previous":
      return files[(index - 1 + files.length) % files.length] ?? null
  }
}

/** Whether a key press asks for the next or previous file. */
export const fileDirectionOf = (press: Press, keyboard: Keyboard): FileDirection | null =>
  isPressed(press, "nextFile", keyboard) ? "next" : isPressed(press, "previousFile", keyboard) ? "previous" : null
