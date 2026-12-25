# Instructions for agents

- Before you write or change a lesson, read [docs/COURSE-FORMAT.md](docs/COURSE-FORMAT.md), the author's
  spec. It names the sample lessons to follow and the checks to run.
- Before you write, change or review a question for the learner, in a quiz or anywhere else in a lesson,
  load the skill [write-questions](.agents/skills/write-questions/SKILL.md).
- Before you add or change anything one can press, open or type into, read
  [Keyboard first](docs/DESIGN.md#keyboard-first): all of umilka has to be quick without a mouse.
- Before you write code, read [Rules for code](docs/DESIGN.md#rules-for-code). `pnpm check` holds them: format, lint,
  types, unit tests and the build, the same command as in CI. Run it before you call a change done.
