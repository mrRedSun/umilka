/** Fixture courses: every problem a course can have, with its message and location. */
import { symlinkSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { formatProblem } from "../src/problem.ts"
import {
  adaptedBlock,
  baseCourse,
  compileAt,
  courseDir,
  courseYaml,
  exercise,
  type Files,
  lessonDir,
  lessonYaml,
  problemsOf,
  quizYaml,
  repository,
} from "./support.ts"

const course = `courses/${courseDir}`
const lesson = `courses/${lessonDir}`
const explainer = (body: string, id = "intro") => `---\nid: ${id}\nkind: explainer\ntitle: Intro\n---\n\n${body}`
/** The body starts on line 7 of the file `explainer` writes. */
const intro = `${lesson}/01-intro.md`
const edit = (path: string, from: string, to: string): Files => {
  const text = baseCourse[path]
  if (typeof text !== "string" || !text.includes(from)) throw new Error(`${path} has no "${from}"`)
  return { [path]: text.replace(from, to) }
}
const step = (path: string) => `${lessonDir}/${path}`

const cases: ReadonlyArray<readonly [string, Files, ReadonlyArray<string>]> = [
  ["the base course is clean", {}, []],

  // Files and directories
  [
    "an unknown file in a step",
    { [step("02-first/notes.txt")]: "x" },
    [`${lesson}/02-first/notes.txt: error: unknown file: a step directory holds step.yaml, *.md and directories`],
  ],
  [
    "a misspelt Markdown file",
    { [step("02-first/instrutions.md")]: "x\n" },
    [`${lesson}/02-first/instrutions.md: error: unknown file instrutions.md: remove or rename it`],
  ],
  [
    "a misspelt directory",
    { [step("02-first/hint/01.md")]: "x\n" },
    [`${lesson}/02-first/hint: error: unknown directory hint/: remove or rename it`],
  ],
  [
    "a file that is not a step",
    { [step("readme.md")]: "x\n" },
    [
      `${lesson}/readme.md: error: unknown file: expected lesson.yaml, *.svg or a step named NN-name.md, NN-name.yaml or NN-name/; rename or remove it`,
    ],
  ],
  [
    "a stray file beside course.yaml",
    { [`${courseDir}/todo.txt`]: "x" },
    [
      `${course}/todo.txt: error: unknown file: expected course.yaml, the summary, assets/ or a module named NN-name/; rename or remove it`,
    ],
  ],
  [
    "a stray file in assets",
    { [`${courseDir}/assets/photo.png`]: "x" },
    [`${course}/assets/photo.png: error: assets/ holds SVG diagrams only: move or remove this`],
  ],
  [
    "a directory that is not a technology",
    { "python/basics/course.yaml": "id: x\n" },
    ["courses/python: error: expected a directory named after a technology (rust): move or remove this"],
  ],
  [
    "a binary file",
    { [step("02-first/starter/main.rs")]: new Uint8Array([0x66, 0x6e, 0x00]) },
    [`${lesson}/02-first/starter/main.rs: error: this is a binary file: only SVG and text files belong in a course`],
  ],
  [
    "a file that is not UTF-8",
    { [step("02-first/instructions.md")]: new Uint8Array([0xff, 0xfe, 0x41]) },
    [`${lesson}/02-first/instructions.md: error: this is not UTF-8 text: only SVG and text files belong in a course`],
  ],
  [
    "a file over 64 KiB",
    { [step("02-first/instructions.md")]: "a".repeat(64 * 1024 + 1) },
    [`${lesson}/02-first/instructions.md: error: the file is larger than 64 KiB: shorten or split it`],
  ],
  [
    "CRLF line endings",
    { [step("02-first/checks/prints.out")]: "---\ntitle: t\n---\r\nfirst\n" },
    [`${lesson}/02-first/checks/prints.out:3: error: use LF line endings, not CRLF`],
  ],
  [
    "a byte order mark",
    { [step("02-first/instructions.md")]: "\ufeffPrint.\n" },
    [`${lesson}/02-first/instructions.md:1: error: remove the byte order mark at the start of the file`],
  ],
  [
    "two steps with one number",
    { [step("03-again.md")]: explainer("Again.\n", "again") },
    [`${lesson}/03-second: error: 03-again.md already has the number 3: give each entry its own`],
  ],

  // YAML
  [
    "an unknown key in lesson.yaml",
    edit(`${lessonDir}/lesson.yaml`, "minutes: 15", "minutes: 15\nminute: 15"),
    [`${lesson}/lesson.yaml:4: error: unknown key "minute": remove it or check its spelling`],
  ],
  [
    "a missing key in module.yaml",
    { [`${courseDir}/01-basics/module.yaml`]: "id: basics\ntitle: Basics\n" },
    [`${course}/01-basics/module.yaml:1: error: missing "summary": add it`],
  ],
  [
    "a wrong type in course.yaml",
    { [`${courseDir}/course.yaml`]: courseYaml.replace("title: Demo", "title: 2") },
    [`${course}/course.yaml:3: error: title: Expected string`],
  ],
  [
    "minutes the schema refuses",
    edit(`${lessonDir}/lesson.yaml`, "minutes: 15", "minutes: 50"),
    [`${lesson}/lesson.yaml:3: error: minutes: expected a value between 5 and 45`],
  ],
  [
    "an id that is not kebab-case",
    edit(`${courseDir}/01-basics/module.yaml`, "id: basics", "id: The Basics"),
    [
      `${course}/01-basics/module.yaml:1: error: id: not a valid id: use lower-case words joined by hyphens, at most 64 characters`,
    ],
  ],
  [
    "a technology that does not match its directory",
    { [`${courseDir}/course.yaml`]: courseYaml.replace("technology: rust", "technology: go") },
    [`${course}/course.yaml:2: error: this course is under rust/, so technology must be rust`],
  ],

  // Steps
  [
    "a step without a kind",
    edit(`${lessonDir}/04-check-up.yaml`, "kind: quiz\n", ""),
    [`${lesson}/04-check-up.yaml:1: error: missing "kind": use explainer, exercise, quiz`],
  ],
  [
    "an unknown kind",
    edit(`${lessonDir}/04-check-up.yaml`, "kind: quiz", "kind: video"),
    [`${lesson}/04-check-up.yaml:2: error: unknown step kind "video": use explainer, exercise, quiz`],
  ],
  [
    "a .md step without front matter",
    { [step("01-intro.md")]: "Hello.\n" },
    [`${intro}:1: error: start with front matter: id, kind and title between two \`---\` lines`],
  ],
  [
    "an unknown front matter key",
    { [step("01-intro.md")]: explainer(adaptedBlock).replace("title: Intro", "title: Intro\nauthor: me") },
    [`${intro}:5: error: unknown key "author": remove it or check its spelling`],
  ],
  [
    "a directory without step.yaml",
    { [step("02-first/step.yaml")]: null },
    [`${lesson}/02-first: error: a step directory needs step.yaml with id, kind and title`],
  ],
  [
    "one key twice",
    { [step("02-first/title.md")]: "x\n" },
    [`${lesson}/02-first/step.yaml:3: error: "title" is also a file or directory: keep one`],
  ],
  [
    "a missing part of an exercise",
    { [step("02-first/instructions.md")]: null },
    [
      `${lesson}/02-first/step.yaml:1: error: missing "instructions": add it to step.yaml, or as instructions.md or instructions/`,
    ],
  ],
  [
    "starter and solution with different files",
    { [step("02-first/solution/util.rs")]: "pub fn f() {}\n" },
    [`${lesson}/02-first: error: starter and solution must have the same files: util.rs is in only one of them`],
  ],
  [
    "a readonly file that is not there",
    edit(`${lessonDir}/02-first/step.yaml`, "kind: exercise", "kind: exercise\nreadonly: [util.rs]"),
    [`${lesson}/02-first: error: readonly file util.rs must be in the starter and identical in the solution`],
  ],
  [
    "a starter without the entry file",
    {
      [step("02-first/starter/main.rs")]: null,
      [step("02-first/solution/main.rs")]: null,
      [step("02-first/starter/util.rs")]: "fn main() {}\n",
      [step("02-first/solution/util.rs")]: "fn main() {}\n",
    },
    [`${lesson}/02-first/starter: error: the starter must contain main.rs: add it`],
  ],
  [
    "a source path the technology refuses",
    { [step("02-first/starter/Main.rs")]: "x\n" },
    [`${lesson}/02-first/starter/Main.rs: error: not an allowed source path: use snake_case names such as main.rs`],
  ],
  [
    "a broken check file",
    { [step("02-first/checks/a.rs")]: "//! title: t\n//! colour: red\nfn run() {}\n" },
    [
      `${lesson}/02-first/checks/a.rs:2: error: unknown key "colour": use title, visibility, expect, panic_message, wall_ms`,
    ],
  ],
  [
    "two files defining one check",
    { [step("02-first/checks/prints.rs")]: "//! title: t\nfn run() {}\n" },
    [
      `${lesson}/02-first/checks/prints.rs: error: prints.out already defines the check prints: rename one of the two files`,
    ],
  ],
  [
    "no visible check",
    { [step("02-first/checks/prints.out")]: "---\ntitle: t\nvisibility: hidden\n---\nfirst\n" },
    [`${lesson}/02-first/checks: error: at least one check must be visible: set \`visibility: visible\` on one`],
  ],
  [
    "seventeen checks",
    Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [step(`02-first/checks/c${i}.rs`), "//! title: t\nfn run() {}\n"]),
    ),
    [`${lesson}/02-first/checks: error: an exercise has at most 16 checks: remove some or combine them`],
  ],
  [
    "a hint not named NN.md",
    { [step("02-first/hints/one.md")]: "x\n" },
    [`${lesson}/02-first/hints/one.md: error: hint files are named NN.md, such as 01.md: rename it`],
  ],
  [
    "two hints with one number",
    { [step("02-first/hints/01.md")]: "x\n", [step("02-first/hints/001.md")]: "y\n" },
    [`${lesson}/02-first/hints/01.md: error: 001.md already has the number 1: give each hint its own number`],
  ],
  [
    "a bad link in a hint",
    { [step("02-first/hints/01.md")]: "See\n[this](http://example.com).\n" },
    [
      `${lesson}/02-first/hints/01.md:2: error: the link "http://example.com" is not allowed: use https://, lesson:<id>, step:<id>, /credits or /licenses/<name>.txt`,
    ],
  ],

  // Quizzes
  [
    "an answer that is not an option",
    edit(`${lessonDir}/04-check-up.yaml`, "answer: a", "answer: c"),
    [`${lesson}/04-check-up.yaml: error: question macro: the answer is not one of the options`],
  ],
  [
    "an unknown question type",
    edit(`${lessonDir}/04-check-up.yaml`, "type: single-choice", "type: essay"),
    [`${lesson}/04-check-up.yaml:5: error: questions[0]: this matches no allowed form: check its \`type\``],
  ],
  [
    "an unknown key in an option",
    edit(`${lessonDir}/04-check-up.yaml`, "text: A macro", "text: A macro\n        hint: no"),
    [
      `${lesson}/04-check-up.yaml:11: error: unknown key "questions[0].options[0].hint": remove it or check its spelling`,
    ],
  ],
  [
    "bad Markdown in a block scalar of a quiz",
    edit(`${lessonDir}/04-check-up.yaml`, "explanation: It is a macro.", "explanation: |\n      It is.\n\n      # No"),
    [
      `${lesson}/04-check-up.yaml:18: error: questions[0].explanation: headings are ## to ####: the step title is the page's only #`,
    ],
  ],
  [
    "a bad option id",
    edit(`${lessonDir}/04-check-up.yaml`, "- id: b", "- id: B!"),
    [`${lesson}/04-check-up.yaml:11: error: questions[0].options[1].id: not an option id: use 1 to 16 of a-z and 0-9`],
  ],

  // Markdown, by line of the file
  [
    "raw HTML",
    { [step("01-intro.md")]: explainer(`${adaptedBlock}\nA Vec<T> here.\n`) },
    [`${intro}:17: error: raw HTML is not allowed: put code such as \`Vec<T>\` in backticks, or remove <T>`],
  ],
  [
    "a link to a step that is not there",
    { [step("01-intro.md")]: explainer(`${adaptedBlock}\n[go](step:nowhere)\n`) },
    [`${intro}:17: error: there is no step "nowhere" in this course: fix the id`],
  ],
  [
    "a bad fence flag",
    { [step("01-intro.md")]: explainer("Text.\n\n```rust,edittable\nfn main() {}\n```\n") },
    [
      `${intro}:9: error: unknown flag "edittable": use editable, compile_fail[=E0000], should_panic, warnunused, ignore, noplayground, group=, file= or name=`,
    ],
  ],
  [
    "a code block that is too large for the technology",
    {
      [step("01-intro.md")]: explainer(
        "```rust,group=g,file=a/b/c/d.rs\n// Original to this course.\n```\n```rust,group=g\n// Original to this course.\n```\n",
      ),
    },
    [`${intro}:7: error: a/b/c/d.rs is not an allowed source path: use snake_case names such as main.rs`],
  ],

  // Ids
  [
    "a step id used twice",
    { ...exercise(step("03-second"), "first") },
    [
      `${lesson}/03-second/step.yaml:1: error: the step id "first" is already used by ${lesson}/02-first: ids are unique within a course`,
    ],
  ],
  [
    "a lesson id used twice",
    Object.fromEntries(
      Object.entries(baseCourse).flatMap(([path, content]) => {
        if (!path.startsWith(`${lessonDir}/`) || typeof content !== "string") return []
        const renamed = content.replaceAll(/^id: (intro|first|second|check-up)$/gm, "id: $1-two")
        const text = renamed.replace("steps: [intro]", "steps: [intro-two]")
        return [[path.replace("01-hello", "02-hello"), text]]
      }),
    ),
    [
      `courses/${courseDir}/01-basics/02-hello/lesson.yaml:1: error: the lesson id "hello" is already used by ${lesson}: ids are unique within a course`,
    ],
  ],

  // Practice
  [
    "two explainers in a row",
    { [step("05-a.md")]: explainer("a\n", "a"), [step("06-b.md")]: explainer("b\n", "b") },
    [
      `${lesson}/06-b.md: warning: the lesson ends with an explainer: end it with an exercise or a quiz`,
      `${lesson}/06-b.md: warning: two explainers in a row: add a practice step between them unless this one cannot stand alone`,
    ],
  ],
  [
    "three explainers in a row",
    {
      [step("05-a.md")]: explainer("a\n", "a"),
      [step("06-b.md")]: explainer("b\n", "b"),
      [step("07-c.md")]: explainer("c\n", "c"),
    },
    [
      `${lesson}/07-c.md: error: 3 explainers in a row: put an exercise or a quiz between them`,
      `${lesson}/07-c.md: warning: the lesson ends with an explainer: end it with an exercise or a quiz`,
    ],
  ],
  [
    "a lesson of 8 minutes",
    edit(`${lessonDir}/lesson.yaml`, "minutes: 15", "minutes: 8"),
    [`${lesson}/lesson.yaml:3: warning: a lesson of 8 minutes is outside 10 to 30: split or merge it`],
  ],
  [
    "one exercise",
    Object.fromEntries(Object.keys(exercise(step("03-second"), "second")).map((path) => [path, null])),
    [`${lesson}/lesson.yaml: error: a lesson needs at least two exercises and this one has 1: add one`],
  ],
  [
    "a lesson of 35 minutes",
    edit(`${lessonDir}/lesson.yaml`, "minutes: 15", "minutes: 35"),
    [`${lesson}/lesson.yaml:3: warning: a lesson of 35 minutes is outside 10 to 30: split or merge it`],
  ],

  // Minutes of a step, the task, and links to code
  [
    "minutes of a step that are not 1 to 45",
    edit(`${lessonDir}/02-first/step.yaml`, "kind: exercise", "kind: exercise\nminutes: 60"),
    [`${lesson}/02-first/step.yaml:3: error: minutes: expected a value between 1 and 45`],
  ],
  [
    "minutes of an explainer that are not a number",
    { [step("01-intro.md")]: explainer(adaptedBlock).replace("title: Intro", "title: Intro\nminutes: long") },
    [`${intro}:5: error: minutes: Expected number`],
  ],
  [
    "two tasks",
    { [step("02-first/instructions.md")]: "## Task\n\nPrint.\n\n## Task\n\nRun.\n" },
    [`${lesson}/02-first/instructions.md:5: error: "## Task" is already above: keep one`],
  ],
  [
    "a link to code that is not in the code block",
    { [step("01-intro.md")]: explainer(`${adaptedBlock}\n- [\`print!\`](code:) prints.\n`) },
    [
      `${intro}:17: error: "print!" is not in code block 1 of this text: write it as it stands in one visible line of the code, in whole words`,
    ],
  ],
  [
    "a heading for code that a question does not have",
    edit(`${lessonDir}/04-check-up.yaml`, "    type: single-choice", "    type: single-choice\n    codeTitle: None"),
    [`${lesson}/04-check-up.yaml:7: error: unknown key "questions[0].codeTitle": remove it or check its spelling`],
  ],

  // Licences
  [
    "neither adaptedFrom nor original",
    { [`${lessonDir}/lesson.yaml`]: lessonYaml.slice(0, lessonYaml.indexOf("adaptedFrom:")) },
    [
      `${intro}:7: error: step "intro" is original (no adaptedFrom entry lists it) but its code claims to come from upstream: list the step or remove the header`,
      `${lesson}/lesson.yaml: error: add adaptedFrom for the upstream pages this lesson uses, or \`original: true\``,
    ],
  ],
  [
    "both adaptedFrom and original",
    { [`${lessonDir}/lesson.yaml`]: `${lessonYaml}original: true\n` },
    [`${lesson}/lesson.yaml: error: a lesson cannot be \`original: true\` and have adaptedFrom: keep one`],
  ],
  [
    "an entry naming a step the lesson does not have",
    edit(`${lessonDir}/lesson.yaml`, "steps: [intro]", "steps: [intro, gone]"),
    [`${lesson}/lesson.yaml:7: error: adaptedFrom lists the step "gone", which is not in this lesson`],
  ],
  [
    "an entry without its copyright",
    edit(`${lessonDir}/lesson.yaml`, "    copyright: Copyright 2024 Google LLC\n", ""),
    [`${lesson}/lesson.yaml:7: error: missing "adaptedFrom[0].copyright": add it`],
  ],
  [
    "adapted code without a header",
    { [step("01-intro.md")]: explainer("```rust\nfn main() {}\n```\n") },
    [
      `${intro}:7: error: step "intro" is adapted: start this code with the upstream header and a change notice, or with "// Original to this course."`,
    ],
  ],
  [
    "attribution missing from a course that needs it",
    { [`${courseDir}/course.yaml`]: courseYaml.slice(0, courseYaml.indexOf("attribution:")) },
    [`${lesson}/lesson.yaml: error: this lesson has adaptedFrom, so course.yaml needs attribution: add it`],
  ],

  // What a course is missing, or has twice
  [
    "a lesson without lesson.yaml",
    { [`${lessonDir}/lesson.yaml`]: null },
    [`${lesson}: error: lesson.yaml is missing: add it`],
  ],
  [
    "a summary that is not there",
    { [`${courseDir}/summary.md`]: null },
    [`${course}/course.yaml:5: error: summary.md does not exist: add it`],
  ],
  [
    "a bad link in the summary",
    { [`${courseDir}/summary.md`]: "a\n\n[x](ftp://example.com)\n" },
    [
      `${course}/summary.md:3: error: the link "ftp://example.com" is not allowed: use https://, lesson:<id>, step:<id>, /credits or /licenses/<name>.txt`,
    ],
  ],
  [
    "a lesson without steps and a module without lessons",
    {
      [`${courseDir}/02-empty/module.yaml`]: "id: empty\ntitle: E\nsummary: e\n",
      [`${courseDir}/03-more/module.yaml`]: "id: more\ntitle: M\nsummary: m\n",
      [`${courseDir}/03-more/01-bare/lesson.yaml`]:
        "id: bare\ntitle: B\nminutes: 10\nobjectives: [b]\noriginal: true\n",
    },
    [
      `${course}/02-empty: error: this module has no lessons: add one`,
      `${course}/03-more/01-bare: error: this lesson has no steps: add one`,
      `${course}/03-more/01-bare/lesson.yaml: error: a lesson needs at least two exercises and this one has 0: add one`,
    ],
  ],
  [
    "a course without modules",
    { "rust/other/course.yaml": courseYaml.replace("id: demo", "id: other"), "rust/other/summary.md": "x\n" },
    ["courses/rust/other: error: this course has no modules: add one"],
  ],
  [
    "a file where a course should be",
    { "rust/notes.txt": "x" },
    ["courses/rust/notes.txt: error: expected a course directory: move or remove this file"],
  ],
  [
    "a key written twice in YAML",
    edit(`${courseDir}/01-basics/module.yaml`, "title: Basics", "title: Basics\ntitle: Basics"),
    [`${course}/01-basics/module.yaml:3: error: invalid YAML: Map keys must be unique`],
  ],
  [
    "YAML that is not key and value",
    { [`${courseDir}/01-basics/module.yaml`]: "- one\n" },
    [`${course}/01-basics/module.yaml:1: error: expected \`key: value\` lines`],
  ],
  [
    "a _tag key",
    edit(`${lessonDir}/04-check-up.yaml`, "kind: quiz", "kind: quiz\n_tag: quiz"),
    [`${lesson}/04-check-up.yaml:3: error: unknown key \`_tag\`: use \`kind\``],
  ],
  [
    "a body key beside the Markdown",
    { [step("01-intro.md")]: explainer(adaptedBlock).replace("title: Intro", "title: Intro\nbody: x") },
    [`${intro}:5: error: \`body\` is the Markdown after the front matter: remove the key`],
  ],
  [
    "a file and a directory setting one key",
    { [step("02-first/hints.md")]: "x\n", [step("02-first/hints/01.md")]: "x\n" },
    [`${lesson}/02-first/hints.md: error: this and another entry both set "hints": remove one`],
  ],
  [
    "a diagram both in the lesson and in assets",
    {
      [step("01-intro.md")]: explainer(`${adaptedBlock}\n::diagram{src="x.svg" alt="x"}\n`),
      [step("x.svg")]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>\n',
      [`${courseDir}/assets/x.svg`]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>\n',
    },
    [`${intro}:17: error: "x.svg" is both here and in assets/: rename one`],
  ],
  [
    "a course id used twice",
    Object.fromEntries(
      Object.entries(baseCourse).map(([path, content]) => [path.replace("rust/demo", "rust/demo-two"), content]),
    ),
    [
      `courses/rust/demo-two/course.yaml:1: error: the course id "demo" is already used by ${course}: course ids are unique`,
    ],
  ],
  [
    "a broken block in a notice",
    { [step("01-intro.md")]: explainer(adaptedBlock.replace("# // SPDX-License-Identifier: Apache-2.0\n", "")) },
    [`${intro}:7: error: the line after the copyright must be "// SPDX-License-Identifier: Apache-2.0"`],
  ],
  [
    "a missing change notice",
    { [step("01-intro.md")]: explainer(adaptedBlock.replace(/# \/\/ Unmodified[^\n]*\n/, "")) },
    [
      `${intro}:7: error: add a change notice after the header: "// Modified from Comprehensive Rust (<path>): <what changed>" or "// Unmodified from Comprehensive Rust (<path>)."`,
    ],
  ],
  [
    "a notice naming a page the lesson does not credit",
    { [step("01-intro.md")]: explainer(adaptedBlock.replace("hello-world.md", "other.md")) },
    [
      `${intro}:7: error: the notice names src/types-and-values/other.md, but lesson.yaml does not credit it for step "intro": add the step to that page's adaptedFrom entry`,
    ],
  ],
  [
    "code from a source file with the short header",
    { [step("01-intro.md")]: explainer(adaptedBlock.replace("hello-world.md", "hello.rs")) },
    [
      `${intro}:7: error: code from src/types-and-values/hello.rs needs the complete upstream header, all fourteen lines`,
    ],
  ],
  [
    "an incomplete licence header",
    {
      [step("01-intro.md")]: explainer(
        "```rust\n// Copyright 2024 Google LLC\n// SPDX-License-Identifier: Apache-2.0\n//\n// Licensed under the Apache License.\n```\n",
      ),
    },
    [`${intro}:7: error: the licence header is incomplete or changed: copy all fourteen lines exactly`],
  ],
  [
    "an upstream path that leaves the repository",
    edit(`${lessonDir}/lesson.yaml`, "path: src/", "path: ../src/"),
    [
      `${intro}:7: error: the notice names src/types-and-values/hello-world.md, but lesson.yaml does not credit it for step "intro": add the step to that page's adaptedFrom entry`,
      `${lesson}/lesson.yaml:7: error: "../src/types-and-values/hello-world.md" is not a path in the upstream repository`,
    ],
  ],

  // Diagrams
  [
    "a diagram that is not there",
    { [step("01-intro.md")]: explainer(`${adaptedBlock}\n::diagram{src="x.svg" alt="x"}\n`) },
    [`${intro}:17: error: no diagram "x.svg" in this directory or in assets/: add the file`],
  ],
  [
    "a hostile diagram",
    {
      [step("01-intro.md")]: explainer(`${adaptedBlock}\n::diagram{src="x.svg" alt="x"}\n`),
      [step("x.svg")]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">\n<script/>\n</svg>\n',
    },
    [`${lesson}/x.svg:2: error: the element <script> is not allowed: remove it`],
  ],
  [
    "a diagram nothing shows",
    { [step("x.svg")]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>\n' },
    [`${lesson}/x.svg: warning: no ::diagram shows this file: use it or remove it`],
  ],
]

describe("validate", () => {
  for (const [name, changes, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function* () {
        expect(yield* problemsOf(changes)).toEqual(expected)
      }),
    )
  }

  it.effect("invalid YAML is reported with its line", () =>
    Effect.gen(function* () {
      const problems = yield* problemsOf({ [`${lessonDir}/lesson.yaml`]: "id: hello\ntitle: [\n" })
      expect(problems[0]).toMatch(new RegExp(`^${lesson}/lesson\\.yaml:3: error: invalid YAML: `))
    }),
  )

  it.effect("symlinks are refused, wherever they point", () =>
    Effect.gen(function* () {
      const root = repository({ [step("02-first/instructions.md")]: null })
      symlinkSync("/etc/hostname", join(root, "courses", step("02-first/instructions.md")))
      const { problems } = yield* compileAt(root)
      expect(problems.map(formatProblem)).toEqual([
        `${lesson}/02-first/instructions.md: error: symlinks are not allowed: replace it with a real file or remove it`,
        `${lesson}/02-first/step.yaml:1: error: missing "instructions": add it to step.yaml, or as instructions.md or instructions/`,
      ])
    }),
  )

  it.effect("reports every problem of every step in one run", () =>
    Effect.gen(function* () {
      const problems = yield* problemsOf({
        [step("01-intro.md")]: explainer("# one\n\n<br>\n\n```rust\nfn main() {}\n```\n"),
        [step("02-first/step.yaml")]: "id: first\nkind: exercise\ntitle: T\nmode: fast\ncolour: red\n",
        [step("03-second/checks/prints.out")]: "nothing\n",
        [step("04-check-up.yaml")]: quizYaml
          .replace("answer: a", "answer: z")
          .replace("explanation: It", "explaination: It"),
      })
      expect(problems.map((line) => line.split(": error: ")[0])).toEqual([
        `${intro}:7`,
        `${intro}:9`,
        `${intro}:11`,
        `${lesson}/02-first/step.yaml:4`,
        `${lesson}/02-first/step.yaml:5`,
        `${lesson}/03-second/checks/prints.out:1`,
        `${lesson}/04-check-up.yaml:5`,
        `${lesson}/04-check-up.yaml:15`,
      ])
    }),
  )
})
