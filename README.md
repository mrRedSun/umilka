# codepath

A self-hosted, invite-only platform for learning programming technologies in the browser.
Learners read explainers, run and edit code, solve exercises that check their code, and
answer quizzes. The first course is Rust fundamentals, adapted from Comprehensive Rust.

Status: design phase. The repository holds the design, the course format, one sample lesson
and a typed sketch of every package with unimplemented bodies. Nothing runs yet.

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
pnpm typecheck
pnpm --filter @workspace/web routes   # regenerate the route tree after adding routes
```

Deployment is Docker Compose: the app on one host and the compile service in its own VM.
Images are built and published only by CI. See docs/DESIGN.md, "Deployment".

## Content licences

Course content adapted from Comprehensive Rust is CC BY 4.0 (prose) and Apache 2.0 (code);
see [NOTICE](NOTICE). The platform's own licence is not chosen yet.
