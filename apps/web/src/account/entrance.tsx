/** The pages before one is signed in: the form on the left, and what umilka is on the right. */
import { brand } from "@workspace/brand"
import { BookOpen, Cpu, UserRound } from "lucide-react"
import type { ReactNode } from "react"
import { CodePictureView } from "../components/code-picture.tsx"
import { FullPage } from "../components/shell.tsx"
import { State } from "../components/state.tsx"
import { Stitches } from "../components/stitches.tsx"

export const Entrance = ({ children }: { readonly children: ReactNode }) => (
  <FullPage className="grid gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
    <div className="mx-auto w-full max-w-md self-center lg:py-6">{children}</div>
    <Introduction />
  </FullPage>
)

const facts = [
  [BookOpen, "Read a little, then do it", "Short explanations, with exercises and questions between them."],
  [Cpu, "Real programs", "A real compiler builds your code, and it runs in your browser."],
  [UserRound, "Nothing is lost", "Your code and your progress are kept in your account."],
] as const

const Introduction = () => (
  <section
    aria-labelledby="introduction"
    className="linen grid content-center justify-items-center rounded-xl bg-muted p-2.5 sm:p-6"
  >
    <div className="grid w-full max-w-3xl gap-6 rounded-lg bg-background p-4 sm:p-8">
      <div>
        <h2 id="introduction" className="title max-sm:text-[1.75rem]">
          Learn to program by writing programs
        </h2>
        <p className="mt-3 max-w-prose text-muted-foreground">
          {brand.name} is a place for programming courses. You write code in the page and see at once whether it works.
        </p>
      </div>
      <Example />
      <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
        {facts.map(([Icon, title, words]) => (
          <li key={title}>
            <Icon aria-hidden="true" className="size-5" />
            <h3 className="mt-2 leading-snug">{title}</h3>
            <p className="mt-1 text-muted-foreground leading-snug">{words}</p>
          </li>
        ))}
      </ul>
    </div>
  </section>
)

/** An exercise that has just been solved, as a picture. */
const Example = () => (
  <div className="overflow-hidden rounded-lg">
    <div className="on-code px-4 pt-4 sm:px-5">
      <p className="flex justify-between gap-4">
        <span className="font-bold">Print a greeting</span>
        <span className="font-mono text-mono text-muted-foreground">main.rs</span>
      </p>
      <CodePictureView label="A small program in Rust that prints a greeting." lines={program} className="mt-2" />
    </div>
    <div className="on-done flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-2 pr-2 pl-4 font-semibold sm:pl-5">
      <State is="done">All checks passed</State>
      <Stitches
        stretches={lesson}
        gap={1}
        className="w-full max-w-72 gap-1.5 rounded-md bg-background px-3.5 py-2.5 font-normal"
      >
        3 of 5 steps in this lesson done
      </Stitches>
    </div>
  </div>
)

const lesson = (["done", "done", "done", "current", "open"] as const).map((is) => ({ columns: 7, is }))

const program = [
  [
    { text: "fn ", kind: "keyword" },
    { text: "greet", kind: "function" },
    { text: "(name: &", kind: null },
    { text: "str", kind: "type" },
    { text: ") {", kind: null },
  ],
  [
    { text: "    ", kind: null },
    { text: "println!", kind: "macro" },
    { text: "(", kind: null },
    { text: '"Hi, {name}!"', kind: "string" },
    { text: ");", kind: null },
  ],
  [{ text: "}", kind: null }],
  [],
  [
    { text: "fn ", kind: "keyword" },
    { text: "main", kind: "function" },
    { text: "() {", kind: null },
  ],
  [
    { text: "    greet(", kind: null },
    { text: '"Ada"', kind: "string" },
    { text: ");", kind: null },
  ],
  [{ text: "}", kind: null }],
  [],
] as const
