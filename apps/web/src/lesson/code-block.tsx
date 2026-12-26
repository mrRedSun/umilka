/** A program inside a text: to read, to run, or to change and run. */
import { CodeEditor } from "../editor/code-editor.tsx"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { cn } from "../lib/cn.ts"
import { FileTabs } from "./file-tabs.tsx"
import { OutputPanel } from "./output.tsx"
import { RunButton } from "./run-button.tsx"
import { type Program, useProgram } from "./use-program.ts"

export const CodeBlockView = ({ block }: { readonly block: Program }) => {
  const { runnable = false, editable = false, showWarnings = false } = block
  const program = useProgram(block)
  return (
    <div className={cn("not-prose overflow-hidden rounded-lg", runnable && "border-[1.5px] border-input")}>
      <div className="on-code">
        <FileTabs files={program.paths} active={program.path} onSelect={program.select} readonly={[]} />
        <CodeEditor
          key={program.path}
          {...program.editorProps}
          label={program.paths.length === 1 ? "Code" : program.path}
        />
      </div>
      {runnable && (
        <>
          <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
            <RunButton {...program} size="small" />
            <p className="text-muted-foreground leading-snug max-sm:order-last max-sm:basis-full">
              {program.purpose ?? (editable ? "You can change this program and run it again." : "")}
            </p>
            {editable && <VimTrouble />}
          </div>
          <OutputPanel
            activity={program.activity}
            idle="The output appears here."
            showWarnings={showWarnings}
            goTo={program.goTo}
            className="h-36 border-border border-t"
          />
        </>
      )}
    </div>
  )
}
