# codepath

A self-hosted, invite-only platform for learning programming technologies in the browser.
Learners read explainers, run and edit code, solve exercises that check their code, and
answer quizzes. The first course is Rust fundamentals, adapted from Comprehensive Rust.

Status: phases 1 and 2 of the [plan](docs/PLAN.md) are done. `packages/domain` and
`packages/content` are implemented and tested, as are the Rust fence and check-file parsers in
`packages/tech-rust`. The rest is still a typed sketch with unimplemented bodies. There is no
app to run yet.

## Documents

- [Design](docs/DESIGN.md): architecture, extension points, request flows, sandbox threat
  model, auth, persistence, testing and deployment.
- [Course format](docs/COURSE-FORMAT.md): the author's spec.
- [Plan](docs/PLAN.md): implementation phases and the Rust lesson map.
- [Glossary](GLOSSARY.md) and [decisions](docs/adr/).

## How it works

The server compiles learner Rust to `wasm32-wasip1` in a sandbox (nsjail inside a dedicated
VM in production) and never runs it. The learner's browser runs the program in a Web Worker.
Courses are files in `courses/`, compiled into bundles at build time. Progress lives in
SQLite.

Stack: TypeScript, Effect v4, TanStack Start (React SSR), shadcn/ui on Tailwind, CodeMirror
6, SQLite.

## Development

Requires Node 24 and pnpm 12.

```sh
pnpm install
pnpm check     # everything CI runs: format, lint, types, tests, licences, advisories, web build
pnpm format    # fix formatting and import order
pnpm test      # tests only, the layer test included
pnpm routes    # regenerate the route tree after adding routes
pnpm content   # the course CLI: validate, lock, check-lock, notice, upstream, build, new
```

After editing a course, run `pnpm content lock` and `pnpm content notice`, then commit what
they change. `pnpm content upstream` compares attribution with the pinned upstream commit; it
needs the network, so CI runs it as its own job.

`pnpm check` needs the network for the advisory check. `tools/layers.ts` holds the allowed
dependencies between packages, and `tools/licences.ts` the allowed licences with each accepted
exception and its reason.

Deployment is Docker Compose: the app on one host and the compile service in its own VM.
Images are built and published only by CI. See docs/DESIGN.md, "Deployment".

## Content licences

The Rust course is an independent adaptation of
[Comprehensive Rust](https://github.com/google/comprehensive-rust) by Google LLC and the
Comprehensive Rust contributors, and is not affiliated with or endorsed by Google. Following
the upstream README, adapted code is under the Apache License 2.0
([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)) and adapted text and images under
CC BY 4.0 ([LICENSES/CC-BY-4.0.txt](LICENSES/CC-BY-4.0.txt)). Details and changes are in
[NOTICE](NOTICE) and in each lesson's attribution. The platform's own licence is not chosen
yet; it will exclude content under `courses/` that has its own licence.
