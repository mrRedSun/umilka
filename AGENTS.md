# Instructions for agents

- Before you write or change a lesson, read [docs/COURSE-FORMAT.md](docs/COURSE-FORMAT.md), the author's
  spec. It names the sample lessons to follow, the checks to run, and how to make sure that a lesson
  [teaches before it asks](docs/COURSE-FORMAT.md#teach-before-you-ask).
- Before you write, change or review a question for the learner, in a quiz or anywhere else in a lesson,
  load the skill [write-questions](.agents/skills/write-questions/SKILL.md).
- A pull request with something a learner can notice adds one line under `## Next` in
  [CHANGELOG.md](CHANGELOG.md): one sentence in plain words, for somebody who learns with umilka, about what
  they notice. Any other pull request adds no line. The one that prepares a release turns `## Next` into the
  version and the date: [Say what is new](docs/RELEASES.md#say-what-is-new).
- Before you add or change anything one can press, open or type into, read
  [Keyboard first](docs/DESIGN.md#keyboard-first): all of umilka has to be quick without a mouse.
- Before you write code, read [Rules for code](docs/DESIGN.md#rules-for-code). `pnpm check` holds them: format, lint,
  types, unit tests and the build, the same command as in CI. Run it before you call a change done.
