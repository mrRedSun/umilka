/** `content new`: a step that already validates, for the author to fill in. */
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { StepKindTag, Technology } from "@workspace/domain"

interface Draft {
  readonly id: string
  readonly title: string
  readonly technology: Technology
}

/** The files of a new step, by path below the lesson directory. */
type Template = (name: string, draft: Draft) => Readonly<Record<string, string>>

/** Typed over every registered kind, so a new kind cannot be left without a template. */
const templates: { readonly [Kind in StepKindTag]: Template } = {
  explainer: (name, { id, title }) => ({
    [`${name}.md`]: `---
id: ${id}
kind: explainer
title: ${title}
---

Write the explanation here.
`,
  }),
  exercise: (name, { id, title, technology }) => {
    const { entry } = technology.source
    return {
      [`${name}/step.yaml`]: `id: ${id}\nkind: exercise\ntitle: ${title}\n`,
      [`${name}/instructions.md`]: "Say what the learner has to change.\n",
      [`${name}/starter/${entry}`]: 'fn main() {\n    println!("change me");\n}\n',
      [`${name}/solution/${entry}`]: 'fn main() {\n    println!("done");\n}\n',
      [`${name}/checks/prints_done.out`]: "---\ntitle: main prints done\n---\ndone\n",
    }
  },
  quiz: (name, { id, title }) => ({
    [`${name}.yaml`]: `id: ${id}
kind: quiz
title: ${title}
questions:
  - id: first
    type: single-choice
    prompt: Ask one question.
    options:
      - id: a
        text: The right answer
      - id: b
        text: A wrong answer
        feedback: Say why this is wrong.
    answer: a
    explanation: Say why the right answer is right.
`,
  }),
}

export const titleOf = (slug: string): string => `${slug.charAt(0).toUpperCase()}${slug.slice(1).replaceAll("-", " ")}`

/** Writes a new step into `lesson`, never over an existing file. Returns the files written. */
export const scaffoldStep = (
  lesson: string,
  kind: StepKindTag,
  number: number,
  draft: Draft,
): ReadonlyArray<string> => {
  const name = `${String(number).padStart(2, "0")}-${draft.id}`
  const files = Object.entries(templates[kind](name, draft))
  for (const [path, text] of files) {
    const target = join(lesson, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text, { flag: "wx" })
  }
  return files.map(([path]) => path)
}
