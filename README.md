# umilka

A self-hosted, invite-only platform for learning programming technologies in the browser.
Learners read explainers, run and edit code, solve exercises that check their code, and
answer quizzes. The first course is Rust fundamentals, adapted from Comprehensive Rust.

The name comes from the Ukrainian "уміло", "skilfully". It is always in lower case.

Status: phases 1 to 5 of the [plan](docs/PLAN.md) are done. The two sample lessons work end to end on
a developer's machine, for one development learner. Accounts come in phases 6 and 7, and nothing is
deployed before that.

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

Try it, with Docker running:

```sh
pnpm install
pnpm dev:stack    # builds and starts everything, then open http://localhost:3000; Ctrl-C stops it
```

There is no sign-in yet: whoever can open the page is the development learner and can use the
compiler, whose development jail is for your own code only. So it listens on 127.0.0.1. To reach it
from another device on a network you trust, name both addresses:

```sh
HOST=0.0.0.0 PUBLIC_ORIGIN=http://192.0.2.7:3000 pnpm dev:stack    # this machine's own address
```

`PORT` changes the port. Progress is kept in `data/dev`; delete that directory to start over. The
app's settings are in [docs/DESIGN.md](docs/DESIGN.md#configuration).

```sh
pnpm check     # everything CI runs: format, lint, types, tests, licences, advisories, web build
pnpm format    # fix formatting and import order
pnpm test      # tests only, the layer test included
pnpm routes    # regenerate the route tree after adding routes
pnpm content   # the course CLI: validate, verify, lock, check-lock, notice, upstream, build, new

pnpm check:sandbox   # real compiler container: escape suite, harness, content verify; needs Docker
pnpm check:e2e       # the built app, the sandbox and Chromium together; needs both of the above
pnpm check:browser   # browser executor and Vim keys; first: pnpm exec playwright install chromium
pnpm fixtures        # rebuild the runner's probe program after editing probes.rs
pnpm timings         # Run and Check, from the page to the graded result
```

On one machine, run `check:sandbox` and `check:e2e` one after the other. Each file of `check:sandbox`
adds and removes a Docker network, and Chromium drops its open requests whenever that happens
(`net::ERR_NETWORK_CHANGED`). At its end it also looks for containers left behind, and would find
those of `check:e2e`. CI gives each suite a machine of its own.

After editing a course, run `pnpm content lock` and `pnpm content notice`, then commit what
they change. `pnpm content upstream` compares attribution with the pinned upstream commit; it
needs the network, so CI runs it as its own job.

### Vim mode

Every editor has a "Vim" switch, and "Keys" beside it lists what is worth knowing. It behaves like
Neovim without a configuration; [docs/DESIGN.md](docs/DESIGN.md#vim-mode) lists the differences.
Yanks reach the system clipboard on https and on localhost. On plain http at another address the
browser has no clipboard, so they stay inside the page.

### Compile sandbox

The compile service and its development jail run in Docker. The jail limits resources but keeps
nothing confidential from the code it compiles, so give it only your own code.

```sh
export COMPILER_TOKEN=$(openssl rand -hex 32)   # throwaway, used nowhere else
export COMPILER_URL=http://127.0.0.1:8787
docker compose -f deploy/dev/compose.yaml up --build --detach --wait
pnpm content verify                             # compile and run all author code
docker compose -f deploy/dev/compose.yaml logs
docker compose -f deploy/dev/compose.yaml down --volumes
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `COMPILER_TOKEN` | required, 32 characters or more | the bearer token of the service |
| `COMPILER_PORT` | 8787 | port on 127.0.0.1 |
| `COMPILER_SLOTS`, `COMPILER_QUEUE` | 2, 16 | compiles at once, and how many may wait |

The jail keeps no state, so there is nothing to back up. To go back, check out the earlier
commit and run `up --build` again.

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
