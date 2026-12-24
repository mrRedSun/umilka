/** What a program or the compiler wrote, and the places in the code it speaks of. */
import { cn } from "../lib/cn.ts"

export type GoTo = (file: string, line: number) => void

/** Runs of text the program or the compiler wrote, shown exactly as written. */
export const Verbatim = ({
  label,
  drawing = false,
  children,
}: {
  readonly label?: string
  /** The compiler draws with characters: wrapping would take the picture apart. */
  readonly drawing?: boolean
  readonly children: string
}) => (
  <div>
    {label !== undefined && <p className="text-muted-foreground">{label}</p>}
    <pre
      className={cn(
        "font-mono text-mono",
        drawing ? "overflow-x-auto" : "whitespace-pre-wrap [overflow-wrap:anywhere]",
      )}
      {...(drawing ? { tabIndex: 0 } : {})}
    >
      {children}
    </pre>
  </div>
)

export const Place = ({
  file,
  line,
  goTo,
}: {
  readonly file: string
  readonly line: number
  readonly goTo?: GoTo | undefined
}) => {
  const words = `${file}, line ${line}`
  return goTo === undefined ? (
    words
  ) : (
    <button type="button" className="link" onClick={() => goTo(file, line)}>
      {words}
    </button>
  )
}
