/** The files of a program. One file needs no tabs. */
import type { FilePath } from "@workspace/domain"
import { TabStrip } from "../components/ui/tabs.tsx"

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
}) =>
  files.length < 2 ? null : (
    <TabStrip
      label="Files"
      active={active}
      onSelect={onSelect}
      className="border-border border-b px-2"
      tabs={files.map((path) => ({
        value: path,
        content: (
          <>
            {path}
            {locked.includes(path) && <span className="font-sans"> (read only)</span>}
          </>
        ),
      }))}
    />
  )
