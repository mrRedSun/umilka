# umilka

A self-hosted, invite-only platform for learning programming technologies in the browser.
Learners read explainers, run and edit code, solve exercises that check their code, and
answer quizzes. The first course is Rust fundamentals, adapted from Comprehensive Rust.

The name comes from the Ukrainian "уміло", "skilfully". It is always in lower case.

Status: phases 1 to 7 of the [plan](docs/PLAN.md) are done. Two sample lessons are finished, and
more are being written. Since 2026-12-24 a first test server runs with release 0.2.0.

**To run it yourself, follow [docs/DEPLOY.md](docs/DEPLOY.md)**, on one server or with the compiler in VMs.

## Documents

- [Deploy](docs/DEPLOY.md): from an empty server to the first learner.
- [Changelog](CHANGELOG.md): what a learner can notice in each version.
- [Design](docs/DESIGN.md): architecture, extension points, request flows, sandbox threat
  model, auth, persistence, testing and deployment.
- [Operations](docs/OPERATIONS.md): looking after the app: reverse proxy, backups, restore, upgrade, going back.
- [The compile machines](docs/COMPILE-MACHINE.md): looking after the VMs that compile.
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

## Supported browsers

A current Chrome, Edge, Firefox or Safari on a computer. The tests drive the builds that Playwright ships,
on Linux:

| Engine | Version tested | Of |
| --- | --- | --- |
| Chromium | 161 | Chrome, Edge |
| Firefox | 162 | Firefox |
| WebKit | 27.2 | Safari |

Not tested yet: phones and tablets, with their on-screen keyboards; Safari and the other browsers on a real Mac,
and their shortcuts; Windows; screen readers; older versions
([#21](https://github.com/mrRedSun/umilka/issues/21)).

Running code needs WebAssembly and workers that are JavaScript modules. A browser without them, or with them
switched off by a protected mode, says so on the lesson page: there a learner can read, write code and answer
quizzes, but not run or check.

## Development

Requires Node 24, at least the version in `.nvmrc`, and pnpm 12.

Try it, with Docker running:

```sh
pnpm install
pnpm dev:stack    # builds and starts everything, then open http://localhost:3000; Ctrl-C stops it
```

There is no sign-in in this mode: whoever can open the page is the development learner and can use the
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
pnpm test      # tests only, the layer test included; needs openssl
pnpm routes    # regenerate the route tree after adding routes
pnpm content   # the course CLI: validate, verify, lock, check-lock, notice, upstream, build, new

pnpm check:sandbox   # real compiler container: escape suite, harness, content verify; needs Docker
pnpm check:nsjail    # the same against the production jail; needs Docker 28 and cgroup v2
pnpm check:e2e       # the built app, the sandbox and a browser together; needs both of the above
pnpm check:deploy    # both images as production starts them; needs Docker, nsjail's needs, openssl, Chromium, systemd
pnpm check:release   # the push of a release, to a registry on this machine; needs Docker
pnpm check:browser   # browser executor, Vim keys and motion; first: pnpm exec playwright install chromium
pnpm fixtures        # rebuild the runner's probe program after editing probes.rs
pnpm jail:cost       # what a compile job costs in each jail
pnpm timings         # Run and Check, from the page to the graded result
pnpm check:size      # after pnpm build: what the browser downloads, against its budget
```

On one machine, run `check:sandbox`, `check:e2e` and `check:deploy` one after the other. The first and
the last add and remove Docker networks, and Chromium drops its open requests whenever that happens
(`net::ERR_NETWORK_CHANGED`). At its end `check:sandbox` also looks for containers left behind, and
would find those of the others. CI gives each suite a machine of its own.

`check:browser` and `check:e2e` run in Chromium. `TEST_BROWSER=firefox` or `TEST_BROWSER=webkit` picks another
engine, which `pnpm exec playwright install firefox webkit` fetches.

CI runs a suite only when a change touches something it tests. [tools/ci.ts](tools/ci.ts) has the rule, and
says what a change starts: `node tools/ci.ts courses/rust/x.md apps/web/src/y.tsx`. A file it does not know
starts everything. A draft pull request runs `pnpm check` alone, so keep one a draft while you still push to
it. `main` does not repeat what a pull request passed with exactly the same files, and neither does a release
when a full run passed in the last 24 hours. The weekly run runs everything. How the pipeline is laid out, and how to add a test file to it:
[docs/DESIGN.md](docs/DESIGN.md#the-pipeline).

After editing a course, run `pnpm content lock` and `pnpm content notice`, then commit what
they change. `pnpm content upstream` compares attribution with the pinned upstream commit; it
needs the network, so it is not part of `pnpm check`. CI runs it after that.

### Accounts

```sh
AUTH_MODE=accounts pnpm dev:stack    # prints a link that makes the first account, an admin
```

The first account manages the others at `/admin`. To try single sign-on, set `OIDC_ISSUER`,
`OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` as well;
[docs/DEPLOY.md](docs/DEPLOY.md#3-the-identity-provider) says what the provider needs. An
admin then needs single sign-on, unless you also set `ADMIN_REQUIRE_SSO=false`.

Open it on `localhost`. At any other address accounts need https, because browsers keep the session
cookie nowhere else. In a second terminal, while the app runs:

```sh
pnpm accounts invite                  # a link that makes one account, for 7 days; --admin for an admin
pnpm accounts reset <username>        # a link that sets a new password, for 1 hour
pnpm accounts remove-totp <username>  # for somebody who has lost their authenticator app
pnpm accounts disable <username>      # signs them out everywhere; enable lets them in again
```

Each link is shown once and works once. The command uses the database in `data/dev`; `DATA_DIR` and
`PUBLIC_ORIGIN` name another one. `data/dev/secret-key` seals the secrets of authenticator apps:
without it nobody who uses one can sign in, so it belongs in a backup, apart from the database.

What learners say is wrong with a step is in the same database. `pnpm feedback list` shows it, and
`pnpm feedback` alone lists what else it can do.

The development learner's progress stays in the same database. `pnpm accounts reset dev-learner` gives
that learner a password, so you can go on as them.

### Vim mode

"Vim mode" is in the settings, behind the link at the top right of every page, with a list of the keys
worth knowing. `:help` shows the list while you write. It behaves like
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
| `COMPILER_SLOTS`, `COMPILER_QUEUE` | 2, 0 | compiles at once, and how many may wait here; the app has a queue of its own |

The jail keeps no state, so there is nothing to back up. To go back, check out the earlier
commit and run `up --build` again.

`pnpm check` needs the network for the advisory check. `tools/layers.ts` holds the allowed
dependencies between packages, and `tools/licences.ts` the allowed licences with each accepted
exception and its reason.

Deployment is Docker Compose: `deploy/app` has the app and `deploy/compiler` the compile service.
CI alone publishes the images; [docs/RELEASES.md](docs/RELEASES.md) says how a release is made. To build
both here: `docker buildx bake`.

## Content licences

The Rust course is an independent adaptation of
[Comprehensive Rust](https://github.com/google/comprehensive-rust) by Google LLC and the
Comprehensive Rust contributors, and is not affiliated with or endorsed by Google. Following
the upstream README, adapted code is under the Apache License 2.0
([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)) and adapted text and images under
CC BY 4.0 ([LICENSES/CC-BY-4.0.txt](LICENSES/CC-BY-4.0.txt)). Details and changes are in
[NOTICE](NOTICE) and in each lesson's attribution. The platform's own licence is not chosen
yet; it will exclude content under `courses/` that has its own licence.
