/** The files of a program. One file needs no tabs. Arrow keys move between them, as in any tab list. */
import type { FilePath } from "@workspace/domain"
import type { KeyboardEvent } from "react"
import { cn } from "../lib/cn.ts"

export const FileTabs = ({
  files,
  active,
  readonly: locked,
  onSelect,
}: {
  readonly files: ReadonlyArray<FilePath>
  readonly active: FilePath
  readonly readonly: ReadonlyArray<FilePath>
  /** `clicked` with a mouse or a finger, not chosen with a key. */
  readonly onSelect: (path: FilePath, clicked: boolean) => void
}) => {
  if (files.length < 2) return null
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const index = (files.indexOf(active) + step + files.length) % files.length
    const next = files[index]
    if (next !== undefined) onSelect(next, false)
    const tab = event.currentTarget.children[index]
    if (tab instanceof HTMLElement) tab.focus()
  }
  return (
    <div
      role="tablist"
      aria-label="Files"
      onKeyDown={move}
      className="flex overflow-x-auto border-border border-b px-2"
    >
      {files.map((path) => (
        <button
          key={path}
          type="button"
          role="tab"
          aria-selected={path === active}
          tabIndex={path === active ? 0 : -1}
          onClick={({ detail }) => onSelect(path, detail > 0)}
          className={cn(
            "-mb-px h-10 shrink-0 border-transparent border-b-2 px-3 font-mono text-muted-foreground text-sm -outline-offset-2",
            path === active && "border-primary text-foreground",
          )}
        >
          {path}
          {locked.includes(path) && <span className="font-sans"> (read only)</span>}
        </button>
      ))}
    </div>
  )
}
