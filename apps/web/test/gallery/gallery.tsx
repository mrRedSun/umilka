/**
 * Every shared component in every state it has, for tests/browser/components.test.ts. It is not a page of
 * the app. What needs the router or the server is tested where it is used.
 */
import { type ReactNode, useRef, useState } from "react"
import { Field, Form } from "../../src/components/form.tsx"
import { Notice } from "../../src/components/notice.tsx"
import { type Progress, Spinner, State } from "../../src/components/state.tsx"
import { courseStretches, Seam, Stitches } from "../../src/components/stitches.tsx"
import { ConfirmDialog } from "../../src/components/ui/alert-dialog.tsx"
import { Button } from "../../src/components/ui/button.tsx"
import { Dialog } from "../../src/components/ui/dialog.tsx"
import { useFocusHome } from "../../src/components/ui/focus.ts"
import { Menu, MenuChoice, MenuItem, MenuLink, MenuSeparator } from "../../src/components/ui/menu.tsx"
import { NativeSelect } from "../../src/components/ui/native-select.tsx"
import { Splitter } from "../../src/components/ui/splitter.tsx"
import { Switch } from "../../src/components/ui/switch.tsx"
import { TabStrip } from "../../src/components/ui/tabs.tsx"
import { Toaster, toast } from "../../src/components/ui/toast.tsx"
import { Tooltip, TooltipProvider } from "../../src/components/ui/tooltip.tsx"
import { Onward, Passed, StepBar } from "../../src/lesson/step-bar.tsx"

const Group = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <section aria-label={title} className="mt-10">
    <h2>{title}</h2>
    <div className="mt-4 flex flex-wrap items-center gap-4">{children}</div>
  </section>
)

const words: Readonly<Record<Progress, string>> = {
  open: "Not started",
  current: "In progress",
  done: "Done",
  failed: "Failed",
}
const States = () => (
  <>
    {(["open", "current", "done", "failed"] as const).map((is) => (
      <State key={is} is={is}>
        {words[is]}
      </State>
    ))}
  </>
)

const Buttons = () => (
  <>
    <Button variant="primary">Primary</Button>
    <Button>Outline</Button>
    <Button size="small">Small</Button>
    <Button variant="quiet">Quiet</Button>
    <Button variant="danger">Danger</Button>
    <Button inactive>Inactive</Button>
    <Button variant="primary" inactive aria-busy>
      Busy
    </Button>
  </>
)

/** The button that asks is gone when it is done. */
const Thing = ({ has, onRemove }: { readonly has: boolean; readonly onRemove: () => void }) => (
  <section {...useFocusHome()} aria-label="The thing">
    {has ? (
      <Button variant="danger" onClick={onRemove}>
        Remove
      </Button>
    ) : (
      "Nothing is left."
    )}
  </section>
)
/** What a lesson puts there: a way back, and its steps. */
const Place = () => (
  <>
    <Button>Back</Button>
    <Seam
      className="w-24 sm:w-40"
      gap={1}
      stretches={(["done", "current", "open", "failed"] as const).map((is) => ({
        columns: 5,
        is,
        here: is === "current",
      }))}
    />
  </>
)
const bars = [
  { name: "A step to do", done: false, problem: null },
  { name: "A step with a problem", done: false, problem: "The answer could not be saved." },
  { name: "A step that is done", done: true, problem: null },
] as const

export const Gallery = () => {
  const panel = useRef<HTMLDivElement>(null)
  const finish = useRef<HTMLButtonElement>(null)
  const [finished, setFinished] = useState(false)
  const [asking, setAsking] = useState(false)
  const [losing, setLosing] = useState(false)
  const [hasIt, setHasIt] = useState(true)
  const [reading, setReading] = useState(false)
  const [answer, setAnswer] = useState("nothing yet")
  const [size, setSize] = useState<"small" | "large">("small")
  const [on, setOn] = useState(false)
  const [file, setFile] = useState("one.rs")
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1>Components</h1>
      <p>
        The answer is <output data-testid="answer">{answer}</output>.
      </p>
      <Group title="Buttons">
        <Buttons />
      </Group>
      <Group title="What opens">
        <Button onClick={() => setAsking(true)}>Ask</Button>
        <ConfirmDialog
          open={asking}
          title="Really?"
          confirm="Yes"
          cancel="No"
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            setAnswer("yes")
          }}
        >
          <p>It cannot be taken back.</p>
        </ConfirmDialog>
        <Thing has={hasIt} onRemove={() => setLosing(true)} />
        <ConfirmDialog
          open={losing}
          title="Remove it?"
          confirm="Remove it"
          cancel="Keep it"
          danger
          onClose={() => setLosing(false)}
          onConfirm={async () => {
            await new Promise((done) => setTimeout(done, 300))
            setLosing(false)
            // A moment after the question is gone, as when a page loads its data again.
            setTimeout(setHasIt, 50, false)
          }}
        >
          <p>Somebody would miss it.</p>
        </ConfirmDialog>
        <Button onClick={() => setReading(true)}>Read</Button>
        <Dialog open={reading} onOpenChange={setReading} title="Something to read">
          <p className="mt-3">With words in it.</p>
          <Button className="mt-6" onClick={() => setReading(false)}>
            Close
          </Button>
        </Dialog>
        <Menu trigger={<Button>Account</Button>}>
          <MenuItem onClick={() => setAnswer("first")}>First</MenuItem>
          <MenuItem disabled>Not now</MenuItem>
          <MenuSeparator />
          <MenuChoice
            label="Size"
            value={size}
            onChange={setSize}
            options={(["small", "large"] as const).map((value) => ({ value, content: value }))}
          />
          <MenuSeparator />
          <MenuLink href="#elsewhere">Elsewhere</MenuLink>
        </Menu>
        <TooltipProvider>
          <Tooltip trigger={<Button aria-label="Step 1, not started">1</Button>}>Step 1, not started</Tooltip>
        </TooltipProvider>
        <Button onClick={() => toast("It is gone.", { label: "Undo", go: () => setAnswer("undone") })}>Delete</Button>
      </Group>
      <Group title="Choices">
        <NativeSelect aria-label="Role" defaultValue="user">
          <option value="user">Learner</option>
          <option value="admin">Admin</option>
        </NativeSelect>
        <Switch label="Vim mode" on={on} onChange={setOn} />
        <TabStrip
          label="Files"
          active={file}
          onSelect={(next, clicked) => {
            setFile(next)
            setAnswer(clicked ? "clicked" : "chosen with a key")
          }}
          tabs={["one.rs", "two.rs", "three.rs"].map((value) => ({ value, content: value }))}
        />
        <details className="fold">
          <summary>More</summary>
          <p>What was folded.</p>
        </details>
      </Group>
      <Group title="States">
        <States />
        <Spinner />
        <Passed moving={false}>All checks passed.</Passed>
        <div className="w-60">
          <Stitches stretches={courseStretches({ done: 3, total: 8 })}>3 of 8 steps done.</Stitches>
        </div>
      </Group>
      {(["on-current", "on-done", "on-failed", "on-code"] as const).map((surface) => (
        <div key={surface} className={`mt-6 rounded-lg p-4 ${surface}`}>
          <Group title={`On ${surface.slice(3)}`}>
            <States />
            <Buttons />
            <a href="#elsewhere" className="link">
              Rust fundamentals
            </a>
            <p className="text-muted-foreground">Said more quietly.</p>
          </Group>
        </div>
      ))}
      <Notice className="mt-6">Something to know.</Notice>
      <Notice tone="problem" className="mt-6">
        Something went wrong.
      </Notice>
      <Form submit="Save" send={async () => ({ name: "That name is taken.", form: "Nothing was saved." })}>
        <Field name="name" label="Name" hint="As you like it." />
        <Field name="secret" label="Secret" type="password" />
      </Form>
      <div className="mt-10 flex h-80 rounded-lg border border-border">
        <div ref={panel} id="panel" className="w-(--panel-reading,40%) shrink-0 min-w-40 max-w-3/5 overflow-hidden p-4">
          A panel
        </div>
        <Splitter panel="reading" controls="panel" target={panel} toward="right" label="Width of the panel" />
        <p className="flex-1 p-4">What is beside it</p>
      </div>
      {bars.map(({ name, done, problem }) => (
        <section key={name} aria-label={name} className="mt-10">
          <StepBar place={<Place />} done={done} problem={problem}>
            <Button ref={done ? finish : undefined} variant="primary" onClick={() => setFinished(true)}>
              <Onward>Next step</Onward>
            </Button>
          </StepBar>
        </section>
      ))}
      <section aria-label="Just done" className="mt-10">
        <StepBar place={<Place />} done={finished} spreadsFrom={finished ? finish : null}>
          <Button>Next</Button>
        </StepBar>
      </section>
      <Toaster />
    </main>
  )
}
