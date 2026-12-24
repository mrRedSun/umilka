/** A look at code without an editor. The server has coloured it (server/code-pictures.ts). */
import type { CodePicture, CodeTokenKind } from "@workspace/app"
import { cn } from "../lib/cn.ts"

const colours: Readonly<Record<CodeTokenKind, string>> = {
  comment: "text-(--syntax-comment)",
  keyword: "font-semibold text-(--syntax-keyword)",
  type: "text-(--syntax-type)",
  string: "text-(--syntax-string)",
  number: "text-(--syntax-number)",
  macro: "text-(--syntax-macro)",
  function: "font-semibold text-(--syntax-function)",
}

export const CodePictureView = ({
  lines,
  label,
  className,
}: {
  readonly lines: CodePicture["lines"]
  /** What a screen reader says in place of the code. */
  readonly label: string
  readonly className?: string
}) => (
  <div role="img" aria-label={label} className={cn("fades-out overflow-hidden", className)}>
    <pre className="font-[450] font-mono text-mono">
      {lines.map((line, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a picture never changes, so a place in it is a stable key
        <span key={row} className="block min-h-[1lh]">
          {line.map(({ text, kind }, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: as above
            <span key={at} className={kind === null ? undefined : colours[kind]}>
              {text}
            </span>
          ))}
        </span>
      ))}
    </pre>
  </div>
)
