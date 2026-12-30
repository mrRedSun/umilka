# Design

umilka is a self-hosted learning platform in the style of Codecademy. Invited learners work through
courses in the browser: read explainers, run and edit code, solve exercises that check their
code, answer quizzes. Rust is the first technology; others must be addable without touching
the core. The whole application is TypeScript and Effect with server-side rendering.

Owner decisions so far (2026-12-22): no certificates or leaderboards; practice as much as
possible; Vim mode, Neovim style, without user configuration; the lesson page comes before
accounts, behind a development-only learner; Outdated counts as done and is shown as
Outdated; the solution can be revealed at any time and never completes an exercise; drafts
are stored on the server; credit the upstream course and comply with every licence.

Vocabulary: [`GLOSSARY.md`](../GLOSSARY.md). Decisions: [`docs/adr/`](adr/). Author spec:
[`COURSE-FORMAT.md`](COURSE-FORMAT.md). Build order: [`PLAN.md`](PLAN.md). The typed sketch
in `packages/` and `apps/` is the contract this document describes; `packages/domain`,
`packages/content`, `packages/runner`, `packages/tech-rust`, `packages/app`, `packages/infra`,
`apps/web` and `apps/compiler` are implemented.

## Usage first

An author adds an exercise without writing platform code
([COURSE-FORMAT.md](COURSE-FORMAT.md)):

```
courses/rust/rust-fundamentals/01-basics/02-types-and-values/06-fibonacci/
  step.yaml  instructions.md  notes.md  starter/main.rs  solution/main.rs
  checks/base_cases.rs  checks/main_output.out  hints/01.md
$ pnpm content verify    # solution passes every check, starter fails one, blocks behave
$ pnpm content lock      # the lock diff shows which completions turn Outdated
```

A step renderer runs a check run and records the result. It never computes a status itself
(`apps/web/src/steps/exercise.tsx`):

```ts
const report = await Effect.runPromise(runtime.check({ courseId, stepId: view.id, files }))
if (report._tag === "Graded") {
  const { status } = await send({ _tag: "ChecksRun", ticket: report.ticket, results: report.results })
}
```

A server function is one service call. Decoding, the session recheck and the capability
check happen in the bridge (`apps/web/src/server/functions.ts`):

```ts
export const recordEvidence = createServerFn({ method: "POST" })
  .validator(decodeInput(RecordEvidence))
  .handler(serve(RecordEvidence, (input, { auth }) => Learning.use((l) => l.record(auth, input))))
```

`auth` is an `Authorized<"learn">`. Only `Auth.authorize` can make one, so a service cannot
be called without the recheck, and a compile service cannot be called with a "learn" grant.

Adding a step kind and adding a technology are covered in their own sections below.

## Module map

| Package | Layer | Owns |
| --- | --- | --- |
| `packages/brand` | shared | The product name, page title, cookie and header names. The only place the name is spelled. |
| `packages/domain` | domain | Ids, code and check types, the Doc tree, the course model and bundle schema, the step-kind contract and registry, the three kinds, progress rules, the execution contract, `Principal`, the `Technology` interface. Pure: Effect and Schema only, no I/O. |
| `packages/app` | application | Use cases (`Learning`, `Execution`, `Feedback`, `Auth`, `Accounts`, `AccountsOwner`), the development learner, the ports they need, `Authorized<C>`. No SQL, HTTP, React or TanStack. Its tests run on the real SQLite adapters, so they live in `packages/infra/test`. |
| `packages/infra` | infrastructure | SQLite adapters and migrations, the artifact store, the compile workers (their client, and which of them is up), rate-limit tables, the cryptography (Node's OpenSSL), the catalog loader, validated configuration. |
| `packages/compiler-protocol` | contract | The app-to-sandbox HttpApi: compile and health, and when a request counts as lost. |
| `packages/runner` | runtime | The runtime port (`ExecutionRuntime`, `ServerGateway`, `TechnologyClient`), the `WasiExecutor` with a browser (Web Worker) and a Node (worker_threads) implementation, and the compile-on-server strategy. |
| `packages/tech-rust` | technology | The Rust `Technology` value (fences, check files, build planning, grading), its browser facet (`./client`: CodeMirror mode, runtime) and its grammar for the server (`./parser`). |
| `packages/content` | build time | The content compiler, lock rules, NOTICE generation, the content CLI. |
| `apps/web` | transport and UI | TanStack Start: routes, server functions and the Effect bridge, step renderers, the editor and its lazy Vim chunk, the credits page, "What's new" and the reader of its text, the composition root (`src/server/runtime.ts`). |
| `apps/compiler` | sandbox service | The compile service that runs in the VM: HttpApi server, jail, toolchain profiles. |

Dependencies point one way:

```
brand <- { domain, infra, apps/web }
domain <- { app, runner, tech-rust, content, compiler-protocol, infra, apps/web, apps/compiler }
runner <- { content, apps/web, tech-rust/src/client.ts (the browser facet) }
tech-rust <- apps/web/src/{technologies,technologies.server,technologies.client}.ts   (the client facet lazily),
             packages/content/test/support.ts (fixture courses are Rust courses)
content <- apps/web/scripts/content.ts   (the content CLI's composition root)
app <- { infra, apps/web }
infra <- apps/web/src/server/runtime.ts, apps/web/scripts/{accounts,feedback}.ts   (the composition
         roots of the app and of the owner's two commands)
compiler-protocol <- { infra, content, apps/compiler }
```

The package scope is neutral (`@workspace/*`) and environment variables carry no product
name, so renaming the product touches `packages/brand`, the repository and the image names.
The layer test (`tools/layers.ts` holds this graph as data) reads every `package.json` and every
import with the TypeScript parser, and fails when an edge outside the graph appears. It also
lists the outside modules that brand, domain, app, compiler-protocol, runner and tech-rust may
import; the domain and application layers may import `effect` and nothing else. The four files of
the application that handle passwords, tokens and codes may also import `effect/crypto` and
`effect/encoding`, which are interfaces and arithmetic: infra provides what runs them.
`compiler-protocol` describes its API with `effect/http-api`, and only its `src/loss.ts` may import
`effect/http`: the app and the service both have to tell a lost connection from an answer.

## Layering

| Layer | Contains | Must not |
| --- | --- | --- |
| Domain | invariants, completion rules, schemas, fingerprints | do I/O; import `node:*`, `effect/sql`, `effect/http*` |
| Application | use cases, authorization, admission, rate-limit policy, transactions through ports | know SQL, HTTP, React or TanStack |
| Infrastructure | adapters, configuration validation | hold policy |
| Transport | server functions, the bridge, cookies, CSRF, security headers, request logging | hold business rules |
| UI | routes, step renderers, local UI state | import infra or the runtime |

Any request is three files deep: a server function, a service method, a pure domain
function plus ports.

## Step kinds

A step kind is one value (`packages/domain/src/steps/kind.ts`) holding everything
kind-specific:

| Member | Purpose |
| --- | --- |
| `authoring` | decodes the raw step from disk and compiles it (Markdown to Doc, check files to checks); content CLI only |
| `usualMinutes` | how long such a step takes when its author gives no `minutes` |
| `step` | the compiled step as stored in the course bundle |
| `view`, `toView` | what the browser may see; drops answer keys, solutions and hidden check code |
| `evidence` | what the browser may assert |
| `state`, `initial` | what is remembered per learner and step, as JSON |
| `feedback` | what the learner is told after evidence |
| `recall` | the feedback a learner has already earned, so a reload shows revealed hints and answered questions, and nothing else |
| `apply` | folds one piece of evidence into state; idempotent, order-independent, and never takes a completion away |
| `status` | the completion rule, pure, against the current content |
| `fingerprint` | digest of the completion-relevant content |
| `codeBlocks` | every code block in the step, for the checks that treat all kinds alike |
| `verify` | kind-specific checks for `content verify` |

The registry (`steps/registry.ts`) is the only list of kinds. `Step`, `StepView`,
`EvidenceOf<K>`, the bundle schema and the view schema all derive from it. Generic layers
(bundle loading, the evidence server function, SQLite, roll-ups) see only `StepBehavior`, which
`behaviorOf(step)` returns for one step: JSON in, JSON out, decoding inside. The UI renderer map is
`{ readonly [K in StepKindTag]: StepRenderer<K> }`, so a kind without a renderer does not
compile.

Completion rules in v1:

| Kind | Evidence | Completed when | Verified by |
| --- | --- | --- | --- |
| Explainer | `Continue` | the learner continued | nobody; there is nothing to verify |
| Exercise | `ChecksRun{ticket, results}`, `RevealHint{index}`, `RevealSolution` | one check run passed every current check, citing a ticket for this learner, step and fingerprint | self-attested |
| Quiz | `Answer{questionId, selected}` | every current question answered correctly | the server |

A step is In progress from the first evidence the server accepts, a failed check run or a wrong
answer included. State holds only earliest times, sets and maxima, so evidence can arrive twice
or in any order. A completion is assisted when the solution was revealed before the pass; a
hint or a reveal afterwards changes nothing.

Revealing a solution is allowed at any time and recorded. It never completes the exercise;
passing afterwards completes it as an assisted completion. That keeps one completion rule, and since
`content verify` proves the solution passes, nobody is stuck.

### Adding a kind: Video (planned, not built)

Video would be: `packages/domain/src/steps/video.ts` (source URL and duration, evidence
`Watched{until}`, state = furthest position, completed at 90 percent), one registry line,
`apps/web/src/steps/video.tsx`, one renderer-map line. No migration (state is a JSON column),
no new endpoint (evidence has one generic server function), no content-compiler change (step
normalization is kind-agnostic). The one change outside the kind is the CSP: `media-src`
for the video host, stated here so it is not a surprise.

## Technologies

A technology is a plain value (`packages/domain/src/technology.ts`):

| Member | Used by | Rust |
| --- | --- | --- |
| `source` (SourcePolicy) | server, content CLI | entry `main.rs`, snake_case `.rs` paths, 12 files, 64 KiB |
| `fence` | content CLI | mdbook flags, `#` hidden lines, `group=`/`file=` for multi-file blocks |
| `harness.parseCheck` | content CLI | `//!` header plus `fn run()`; `.out` files for output checks |
| `harness.planRun`, `planCheck` | server | build units; the check build appends one `mod` line to `main.rs` and adds one file per check at the author's path, `checks/<id>.rs`, with one line appended and none changed, so a failing assertion names the author's file and line. An exercise with only output checks needs no test build |
| `harness.grade` | browser, content CLI | exit 0 and libtest's summary "1 passed; 0 failed; 0 ignored", so a mistyped filter and an early `exit(0)` both fail; a trap with "panicked at" is a panic |
| `harness.explain` | browser, content CLI | words for stack overflow, out of memory, timeouts and too much output; the place of a panic; both values of a failed `assert_eq!`; drops the `RUST_BACKTRACE` hint |
| `harness.withoutHiddenChecks` | server | compiler output with everything about hidden checks replaced by plain words |
| `harness.tests` | browser | listing and running learner-written tests (Testing lesson) |
| `harness.version` | fingerprints | bumping it makes exercise completions Outdated |
| `compile` | server | `{ profile: "rust-wasip1-v1" }`; absent for a technology that runs entirely in the browser |

The browser facet is a `TechnologyClient` (`packages/runner`): `editorLanguage()` and
`makeRuntime(gateway)`. Composition roots list technologies: `apps/web/src/technologies.ts`
(server, SSR, content CLI) and `apps/web/src/technologies.client.ts` (lazy browser chunks). A
test asserts both list the same ids.

Adding Python later: a `tech-python` package with a `Technology` whose `compile` is absent
and a client facet running Pyodide in a worker, plus one line in each registry. `prepareCheck`
then returns the units as sources instead of artifacts, and still issues a ticket, so exercise
completion works the same way. No core package changes. Compile flags never appear in app
code: they live in the sandbox's profile table, keyed by profile id.

## Runtime port

```ts
interface ExecutionRuntime {
  run(req: RunRequest, onEvent?): Effect<RunReport, ExecutionRefused>
  check(req: { courseId, stepId, files }, onEvent?): Effect<CheckReport, ExecutionRefused>
}
```

Renderers see only this. Compile failures, traps and timeouts are values in the reports; only
refusals (rate limited, busy, source policy, unsupported, sandbox unavailable) are errors.
Interrupting the Effect terminates the worker, which ends the result but not, at once, the CPU
use (below).

The Rust implementation is `serverCompiledWasi`: `ServerGateway.compileRun` or `prepareCheck`
(server functions), then `loadArtifact` (`GET /api/artifacts/<id>`), then a `WasiExecutor`.
The browser executor is one dedicated module Worker running `@bjorn3/browser_wasi_shim`:
argv, empty environment, pre-supplied stdin, no preopened directories, clocks and randomness
from the browser. The wall clock is enforced from the page by `worker.terminate()` and starts
when the program does, not when its worker loads; the next exec starts a new worker. Memory is capped at link time. The Node executor runs the same
worker code under worker_threads for `content verify`, so authors' solutions are graded by the
code learners run.

**Output is streamed.** Whatever the worker still holds is lost when it is terminated, and the
program holds the worker's thread, so output can be posted only inside a write. Posting every
write would block the page (95 to 242 ms for a flood of one-byte writes). So each stream has a
budget of 32 posts: a write posts at once while there is budget, and one post comes back every
50 ms. A program that prints two lines and then loops silently shows both, also after a long
quiet calculation; a flood settles at 20 posts a second and blocks the page for less than 80 ms.
Only a line printed in the middle of a flood and followed by a silent loop can be lost, and the
timeout message says the last lines may be missing. When a stream reaches 64 KiB the instance
stops with the outcome `OutputLimit`; it does not run on to the wall clock.

**Stopped programs keep a core busy for about 2 s.** That is how Chromium ends a terminated
worker that is looping. At most two such workers may be winding down (terminated less than
2.1 s ago); a third Run, or the next check of a check run, waits until one is gone. The learner
sees "Waiting for the browser to finish stopping the last programs" in the output panel, for at
most 2.1 s, and can press Stop. The wait does not count against the program's own time limit.
With the default 2 s check limit, a check run in which every check times out waits about 0.1 s
before some of them.

**Failures in words.** Rust prints nothing useful when a program runs out of stack, and the
browser's error text means nothing to a learner. `harness.explain` turns both kinds of stack
exhaustion, which each engine words its own way, into "Stack overflow" and a failed allocation into
"Out of memory: programs here can use 64 MiB".

**A browser that cannot run programs.** Running needs WebAssembly, which a protected mode may switch
off, and module workers. The page looks for both, not for the browser's name (`canExecute`). Without
them the technology has no runtime: the lesson page says so, Run and Check are off, and the text, the
editor and the quizzes work as ever.

## Run and Check

Run (an explainer code block or an exercise):

```
editor files -> runtime.run -> compileRun (server function, POST, CSRF header)
  bridge: decode -> Auth.authorize(cookie, "compile")
  Execution.compileRun:
    technology has a compile profile, else "unsupported"
    -> SourcePolicy, else "source-policy"
    -> key = digest(canonical build unit) -> artifact store hit? return it (no queue, no charge)
    -> per-user token bucket, one token per request with a miss (burst 6, then 1 per 5 s),
       else "rate-limited"
    -> in-flight map by key: identical concurrent requests share one compile
    -> the queue: learners take turns; at most COMPILE_QUEUE jobs wait, 30 s at most, else "busy"
    -> a slot on a compile worker that is up (HTTPS to its VM, COMPILE_TIMEOUT_MS); once more when
       the worker was lost; "sandbox-unavailable" when none is up
    -> artifact store put, only for cacheable outputs (below)
    -> compile_jobs row (hit or miss)
  <- Compiled{artifactId, warnings} | CompileFailed{diagnostics} | CompileStopped{detail}
browser: GET /api/artifacts/<id> (owner checked, private immutable cache)
  -> worker exec(argv ["main.wasm"], 5 s) -> RunReport
```

The queue is `packages/app/src/compile-queue.ts` and knows only slots. The workers behind them are
`packages/infra/src/compile-pool.ts` (who is up, and who gets the next job) and `compile-worker.ts` (one
request over HTTP). [ADR 0009](adr/0009-the-app-keeps-the-queue-and-connects-to-compile-workers.md) has the
reasons and the rules. What a learner and the operator see when something fails:

| What happens | The job | The learner |
| --- | --- | --- |
| a worker is away before the job | goes to another one | notices nothing |
| it, or only its jail, is lost during the job | goes once to another one, or to the same one if that is back within 10 s | waits longer |
| it is lost a second time during the same job | ends | "The compiler does not answer. Your code is saved." |
| it answers: compiled, compile error, a limit, a fault | is never repeated | gets that answer |
| it has the job for longer than `COMPILE_TIMEOUT_MS` | is ended | "The compiler took too long to answer." |
| all workers are away | waits 10 s, or as long as asking each once takes when they were away before | "The compiler does not answer. Your code is saved." |
| the queue is full, or the job waited 30 s | ends | "Many programs are being compiled right now." |
| the learner presses Stop or leaves, or the app stops | is ended on the worker, and its slot or place is free | |

Check (an exercise):

```
runtime.check -> prepareCheck({courseId, stepId, files})
  bridge: decode -> Auth.authorize(cookie, "compile")
  Execution.prepareCheck:
    locate the step in the catalog (checks come from content, never from the client)
    -> harness.planCheck: one test build if a check has code; one program build if an output check exists
    -> each unit through the same admission and cache as Run
    -> CheckTicket{random id, user, step, fingerprint}
  <- Ready{ticket, plan: [{id, title, visibility, expect, wallMs, unit, argv}], payload: Wasm{artifacts}}
browser: one fresh instance per planned check, graded by harness.grade
  -> CheckReport{ticket, results}
renderer -> recordEvidence({courseId, stepId, evidence: ChecksRun{ticket, results}})
  bridge: decode -> Auth.authorize(cookie, "learn")
  Learning.record -> LearningStore.modify (one short BEGIN IMMEDIATE transaction)
    -> Exercise.apply: ticket must belong to this user and step and match the current
       fingerprint; result ids must equal the current check ids -> new state
    -> first_completed_at set once -> status derived -> { status, feedback }
```

What the artifact store may cache is decided by type (`CacheableOutput` in
`packages/app/src/ports.ts`): a compiled artifact, a compile failure, and the one limit
outcome that is a property of the source alone: `output`, a byte cap on one file or on the
diagnostics, which the same source passes at the same byte every time. `cpu` and `memory`
are close to deterministic but flap near the limit, `wall` depends on how busy the VM is, and
`pids` depends on what else is compiling (the dev jail shares one limit across jobs), so
those go back to the learner ("took too long or too much memory to compile; try again or
simplify") and are never cached; the per-user token bucket still charges them. An app-side
timeout (`CompilerTooSlow`) is not cached either.

Results go to the server as grades alone; what a program printed stays in the browser.

**Hidden checks stay hidden.** A compile error inside a visible check's file (the learner changed a
signature, say) names that file and line. For a hidden check nothing the compiler says is passed on,
because its messages quote the check's code, values and types:

- Compiler output goes through `harness.withoutHiddenChecks` on the server. A diagnostic whose place
  or text names a hidden check's file becomes one sentence made from its error code, such as "A
  hidden check cannot use your code: a function's parameters or return type are not what the task
  asks for", with the place of the learner's own function when the compiler gave one. A missing
  function is named only when the starter had it. When the learner's own code has errors too, only
  those are shown.
- A title can give a check away, so views and plans hold null for a hidden one, and the learner sees
  "a hidden check".
- A hidden output check sends a digest of the expected text. A hidden panics check still sends its
  message, because the browser has to search for it. The sample course has none.
- While a hidden check runs, its output raises no events, and its report is its grade alone.

What remains is the compiled program itself, which holds the check (see the trust boundary).

A panicking check traps only its own instance. A check that times out is marked timed out,
its worker is replaced, and the remaining checks continue. A ticket whose fingerprint no
longer matches (content changed mid-session) is rejected as stale, and the page reloads the
step.

## Trust boundary

Only the learner's browser executes code, so exercise results are self-attested
([ADR 0001](adr/0001-server-compiles-browser-executes.md)).

- Check tickets stop the cheap forgery (posting "all passed" without compiling) and leave an
  audit trail. They do not stop a learner who edits their own browser. That is accepted.
- Hidden checks are hidden from view, not secret.
- Quiz answer keys, explanations and option feedback stay on the server until the learner
  answers. Quiz completion is the one verified signal, though retries are unlimited.
- The owner has decided: no grades, scores, certificates or leaderboards. Admins see which courses
  each learner has joined and how far they are (#120), and the pages that show it say that exercise
  completions are self-reported.

## Sandbox threat model

Assets: the compile VM, the app host and its data, other learners' code and artifacts, the
Proxmox host, the internal network. Attacker: any invited learner, or anyone holding a stolen
session, submitting arbitrary source.

| Threat | Example | Controls |
| --- | --- | --- |
| Compile-time file read | `include_str!("/etc/passwd")`, `#[path = "/x"] mod m;` | the jail root is an empty tmpfs; only `/job` and the read-only toolchain are mounted; nothing secret in either; `--remap-path-prefix` hides paths in diagnostics |
| Compile-time environment read | `env!("COMPILER_TOKEN")` | environment cleared inside the jail; the bearer token never enters it |
| Compile-time code execution | build scripts, procedural macros, `-C linker` | plain `rustc`; argv fixed per profile, never from the request; no `-L` or `--extern`; the sysroot ships `proc_macro` and `test` besides std, but a bin crate can neither define nor load a procedural macro; stable toolchain, `RUSTC_BOOTSTRAP` unset, `#![feature]` fails |
| rustc or LLVM memory-safety bug | crafted source | namespaces, uid 65534, no capabilities, seccomp allowlist; then the jail container, with no network, no secret and no capability; then the VM kernel; then no egress |
| Resource exhaustion | macro or type recursion, huge `static` arrays, slow linking | cgroup `memory.max` 256 MiB, `pids.max` 32, `RLIMIT_CPU` 10 s, wall 15 s, `RLIMIT_FSIZE` 4 MiB, tmpfs 64 MiB; the job is killed as soon as its diagnostics pass 256 KiB; only the deterministic `output` outcome is cached (see Run and Check) |
| Path tricks | `../x.rs`, absolute paths, symlinks | `FilePath` schema in the app; checked again in the sandbox; files written with `O_EXCL` in a fresh directory |
| Queue flooding | many large distinct compiles | sign-in required; per-user token bucket on misses; single flight per key; one bounded queue in which learners take turns; source caps (12 files, 64 KiB) before queueing; request body cap |
| Lateral movement | an escaped jail | Proxmox firewall: inbound only from the app host, on the compiler port and ssh, outbound denied (DNS included), so a compile worker reaches neither the app nor another worker; the VM holds no user data and no credentials except the token it verifies. All workers share that token and the CA: a token stolen on one of them opens nothing, because there is no way from there to another |
| Learner code against the page | wasm reading cookies or the DOM | wasm runs only in a worker with no DOM; the worker CSP has no `connect-src`; the WASI shim exposes no files or network; the page CSP has no `wasm-unsafe-eval` |
| Learner code against other learners | a crafted artifact id | artifacts are content-addressed and served only to users whose own requests produced them (`compile_jobs`) |

Isolation tool: nsjail per job ([ADR 0002](adr/0002-nsjail-per-job-inside-a-dedicated-vm.md)).
Per job: a fresh directory on tmpfs with the sources, a fresh cgroup with the limits, then
`nsjail --config rustc.cfg` with the profile's argv. The sources are read-only in the jail, and what
the compiler writes stays in a tmpfs of the jail's own. The program comes back through a pipe
(capped). A finalizer, which also runs on interruption, ends the cgroup and removes both. Nothing
persists between jobs.

A killed job reports which limit it hit, so the learner gets a reason and the cache rule
above can hold:

| What ended the job | Limit |
| --- | --- |
| our kill when diagnostics pass 256 KiB; `SIGXFSZ` | `output` |
| `SIGXCPU` | `cpu` |
| our kill at the wall clock | `wall` |
| `SIGKILL` from the cgroup's OOM killer; a full job tmpfs | `memory` |
| a refused thread or process, counted by the cgroup | `pids` |

The linker is a child of rustc, so when a limit hits the linker, rustc exits 1 with an error
that names the signal and points at no source. `interpret.ts` reads the limit from that error; a
program cannot fake it, because `compile_error!` has a place in the source.

Killing at the diagnostics cap matters: the proof measured a source with 2^15 type errors
that wrote 179 MB of diagnostics and held its slot for the full 10 s of CPU time. A rustc
crash or I/O error is not a compile failure and not a limit; the app treats the sandbox as
unavailable for that job, so it never caches the outcome.

Toolchain profile `rust-wasip1-v1` (the compiler image pins the exact stable toolchain;
`apps/compiler/src/profiles.ts` has the full command):

```
/opt/rust/bin/rustc --edition 2024 --target wasm32-wasip1 --crate-type bin --crate-name main
  -C opt-level=1 -C codegen-units=1 -C debuginfo=0 -C strip=symbols -C panic=abort
  -C overflow-checks=on -C debug-assertions=on
  -C link-arg=--max-memory=67108864 -C link-arg=-zstack-size=1048576
  --error-format json --remap-path-prefix <job>/src= [--test]
  -o <job>/out/main.wasm <job>/src/main.rs
```

`rustc` is called by its absolute path inside the toolchain: the job's environment is empty
except for `TMPDIR`, and the rustup proxy fails without `RUSTUP_HOME`. Memory is capped at
64 MiB and the stack at 1 MiB. `--test` is added for test builds and works on stable. No
`--cap-lints`: deny-by-default lints must stay errors because lessons rely on them.
Measured on the dev host with rustc 1.100.1: about 80 ms for a Run build and 120 ms for a test
build of the Fibonacci exercise, before transport and jail startup. ADR 0002 has nsjail's startup cost.

### Dev sandbox and the gap to production

The dev host is an LXC container with Docker and no Rust toolchain. `deploy/dev/compose.yaml`
runs two containers from the one compiler image, behind the same HTTP protocol, so the app code
path is identical:

| | `compiler` (the service) | `jail` (the dev jail) |
| --- | --- | --- |
| User | 10001 | 65534 |
| Holds | the bearer token | no secret; it refuses to start when it sees `COMPILER_TOKEN` |
| Runs | checks, queue, HTTP; never rustc | rustc, one process group per job under rlimits |
| Network | a bridge without NAT, published on 127.0.0.1 only | none |
| Limits | 384 MiB, 64 pids | 768 MiB, 96 pids and 4 CPUs, shared by all jobs; tmpfs `/job` of 64 MiB |

Both have a read-only root, no capabilities, `no-new-privileges` and Docker's default seccomp
profile, and an image without a shell or package manager. They share only a tmpfs volume with
the jail's Unix socket (mode 0660, in a directory only the jail's user and group may enter).

**The service token is out of reach of compiled code.** In the proof one container held both,
and `include_bytes!("/proc/1/environ")` returned the token. A second user in the same container
would also block that read, but switching users needs a capability or a setuid helper, and the
two would still share `/proc`, the network and every world-readable file. Separate containers
need neither, and match production, where the service stays outside each nsjail. The escape
suite proves it: no route reads the token, and a scan of every file and process the compile
user can open does not find it.

**The dev jail is still for the developer's own code only.** These leaks remain, all inside the
jail's container. The suite asserts each one, so a change is noticed:

- Absolute and `../` paths read any world-readable file, such as `/etc/passwd` and the service's
  own bundled code. `#[path = "..."] mod m;` and `const _: () = panic!("{}", include_str!("..."))`
  quote such files in diagnostics.
- `/proc/1/environ` is readable. It holds paths and `APP_ENV`, nothing secret.
- One job can find another running job through `/proc` and read its source.

Every resource bomb failed closed, but jobs share one memory and one pids limit, so a bomb can
also fail a job next to it, and on an unprivileged LXC host one that uses up the memory now and
then makes the jail start again (`oom_score_adj` in `deploy/dev/compose.yaml`). Also missing in
dev: the design's seccomp allowlist, a kernel of its own (the LXC host kernel is shared), and the
VM boundary. `/v1/health` reports `jail: "dev"`, the service refuses to start with it as
`APP_ENV=production` (the default), and in production the app gives such a worker no job and does
not start when it has no other.

### Production sandbox

`deploy/compiler/compose.yaml` runs the same two containers with the nsjail jail:

| | `compiler` (the service) | `jail` (nsjail) |
| --- | --- | --- |
| User | 10001 | 65534; root only until `jail-init` has handed over the cgroup |
| Holds | the bearer token and the key of its certificate, as files | no secret; it refuses to start when it sees a setting for one |
| Capabilities | none | CHOWN, SETGID, SETUID, SETPCAP for `jail-init`, then none |
| Network | https on a bridge without NAT, published on `COMPILER_LISTEN`, 127.0.0.1 by default | none |
| Limits | 256 MiB, 64 pids | 448 MiB, 256 pids; each job 256 MiB, 32 pids, 2 CPUs, tmpfs 64 MiB, 4 MiB per file |

Inside its jail a job has an empty read-only root with the toolchain, two of our helper programs and
the C library, `/dev/null`, its own `/job`, one variable (`TMPDIR`), no `/proc`, no network interface
that is up, and about 60 system calls. ADR 0002 says how that works without `CAP_SYS_ADMIN` and what the host
has to offer.

`JAIL=nsjail` with a jail that does not isolate never starts, and there is no fallback. The jail
tests itself before it opens its socket and at every health check, and the service asks it before it
listens, so `/v1/health` says `nsjail` only when a job was in one a moment ago.

**TLS and secrets.** The service ends TLS itself (1.3 only), so there is no proxy container to scan and
update. `deploy/compiler/certificates.sh` makes the private CA, good for ten years, and the service's
certificate, good for 90 days. Several workers share the token and the CA, and each has a key and a certificate of
its own. Renewing takes a new certificate from the same CA and a new container; the
app pins the CA, so it needs no change. The CA's key is needed for that alone and stays off the VM.

The token and the certificate's key are compose secrets. Compose mounts those as the host's own files, owner
and mode included, so they belong to user 10001 with mode 0400 and nobody else has to read them. The
health check asks over https with the token, and trusts exactly the certificate the service was given. It
fails once that has expired.

| Variable of the service | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `production` | `production` or `development` |
| `JAIL`, `JAIL_SOCKET` | required | `dev` or `nsjail`, and the jail's socket; `dev` is refused in production |
| `COMPILER_TOKEN_FILE` | required in production | a file with the token, 32 characters or more |
| `COMPILER_TOKEN` | unset | the token itself, for development; refused in production, because `docker inspect` shows it |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | required in production | PEM files. Without them the service speaks http |
| `PORT` | 8080 | |
| `COMPILER_SOCKET` | unset | a Unix socket to listen on instead of the port, for the app on the same machine. There is no token and no TLS then, and settings for them are refused |
| `COMPILER_SLOTS` | 2 | jobs at once. `/v1/health` says it, and the app goes by that. `deploy/compiler/compose.yaml` sets 1 |
| `COMPILER_QUEUE` | 0 | jobs that may wait in the service. The app has the queue, so this is only for a service that several apps share, as in our tests |

**On the app's machine.** `deploy/app/one-machine.yaml` puts these two containers next to the app
([ADR 0010](adr/0010-one-machine-uses-the-same-worker-behind-a-unix-socket.md)). The service then listens on a
Unix socket that only it and the app have, and neither container has a network. Every other row of the table
above is the same. `tests/deploy/one-machine.test.ts` compares the containers, and looks from inside them for the
app's data, settings and port. What is missing is the VM: in the table of threats, "then the VM kernel" is the app's
own kernel, and nothing stands behind it.

`pnpm check:nsjail` runs the escape suite against these containers, in CI too. Every file the dev
jail leaks is "not found" there. It adds a probe in the compiler's place, for system calls and limits
that source code cannot reach, and starts broken jails, one wall missing in each, that must refuse to
start. What is left for the VM is in PLAN.md, "To test on a real VM".

## Keyboard first

A priority of the owner's: all of umilka can be used with the keyboard, and quickly. Every change to the
interface is held to it:

- Every action can be reached and done without a mouse, and one always sees where the focus is.
- What a learner does in every exercise has a key of its own, which works wherever the focus is, the editor
  included. `lib/keyboard.ts` spells it, `usePageActions` registers it, and it stands beside its button and in
  the palette.
- When something opens, closes or goes away, the focus is where the work goes on. It is never taken from a place
  the learner has gone to.
- A new key takes nothing from Vim, the browser or a screen reader. "Keys that meet" has the ones that are taken.
- A column that scrolls and has things to focus in it takes `tabindex="-1"`. Firefox would otherwise make the
  column a Tab stop of its own, where the arrow keys scroll it instead of choosing an answer.
- A test does it with real keys.

What each action takes, page by page, was measured for
[#113](https://github.com/mrRedSun/umilka/issues/113). `tests/e2e/key-presses.test.ts` holds the numbers for one
whole exercise: a change that makes a way longer has to change them there. What is still missing is in
[#110](https://github.com/mrRedSun/umilka/issues/110).

## Editor and Vim mode

One editor (`apps/web/src/editor/editor.ts`) serves exercise editors and editable code blocks:
CodeMirror 6 with the technology's language mode, bracket matching, history, search, and
completion of words in the buffer (no language server in v1).

Two settings are easy to lose in a hand-built extension list, and the proof showed both are
needed. `EditorState.allowMultipleSelections.of(true)`: without it, visual block insert
(`<C-v>jjI`) changes only one line. `EditorView.cspNonce.of(nonce)` with the page's nonce:
without it Chromium blocks CodeMirror's `<style>` element under our `style-src`.

### Vim mode

The engine is `@replit/codemirror-vim` 6.4.0, the maintained Vim layer for CodeMirror 6, with
`@replit/codemirror-vim-core` 0.1.0. Writing our own would mean re-implementing it; no other
CodeMirror 6 Vim layer is maintained. `apps/web/src/editor/vim.ts` and the files in `vim/` hold what
the engine lacks or does otherwise.

- **Setting.** "Vim mode" in the settings (`/settings`), off for new learners. The editors' toolbars
  have no switch. It is stored per learner (`learner_settings`), follows them across devices, and
  applies at once to every editor in every page the browser has open: a `BroadcastChannel` tells the
  other pages (`vim-setting.ts`), and each reconfigures a Compartment. Nothing is mounted again, so
  the buffer, cursor, scroll position and undo history stay. An editor here is an exercise file,
  read-only ones included, or an editable code block. A block that is only there to read has no Vim.
  If the server does not take the setting, the settings page says so and offers to save it again, and
  the open pages keep it.
- **Keys.** The settings list the keys of the mode that is on. `:help` (`:h`), and in a lesson "Keys and
  shortcuts" in the palette, with either set of keys, show the same list in a dialog over the exercise, and
  closing it goes back to the code. Both name the keys of the learner's
  own computer ("Keys that meet").
- **Loading.** The Vim code is a chunk of its own, 139 kB (42 kB with Brotli), imported only when the
  setting is on (`vim-mode.tsx` has the only import). When the page opens with Vim on, the code is
  shown as plain text until Vim is there, so `dd` never arrives as text. If the download fails or
  takes over 15 seconds, one toolbar says so and offers to try again, and the standard keys work.
  That is all a toolbar ever says about Vim.
- **No configuration.** No vimrc. `:map` and `:set` work but last only for the page.

| Wanted | How |
| --- | --- |
| The mode in a status line | ours, in Neovim's words (`-- INSERT --`), with `recording @a`, messages, and the pending keys on the right. The `:` or `/` prompt takes the line while it is open. The library's own status line hides the mode while it says anything else |
| Cursor | a block with the character readable on it, a bar in insert mode, an underline in Replace mode, while a command is pending, and on a fold. Nothing blinks |
| Line numbers | ours: `number` with `relativenumber`. The cursor's line has its number, the others their distance; a fold counts as one line, as `j` counts it. `~` marks the empty line CodeMirror shows after a final newline |
| Undo in Vim's steps | ours. CodeMirror's history starts a new event at every pause, cursor move or completion. `u` and `<C-r>` go from one finished command to the next: an insert session with the command that opened it is one step, and so is a macro. Moving the cursor while inserting starts a new step, as in Neovim. A reload loses the history (`undofile` is off by default too) |
| The final newline is not a line | ours. `G`, `Go`, `dG`, `:$`, `:%sort` and `:%norm` end at the last line with text |
| Incremental, highlighted search | `/` and `?`, until `<Esc>`, `<C-l>` or any `:` command. Patterns are Vim's (`\(`, `\<`, `\+`, `\v`), not JavaScript's: the library's `pcre` option is off |
| `Y` yanks to the end of the line, `<C-l>` clears highlighting | mapped |
| System clipboard | what is yanked or deleted without naming a register also goes to the clipboard; `"+p` and `<C-r>+` read it (the browser may ask). The browser's paste works in every mode. Without permission, or on plain http where there is no clipboard, `"+` is a register like any other and nothing complains. `"*` is not wired in the library: use `"+` |
| Visual, visual line, visual block | `v`, `V`, `<C-v>`, `gv`, `o`, block `I` and `A` |
| Text objects | `iw aw iW aW is as ip ap`, brackets and quotes; `a"` takes the space beside the quotes, which is ours. `it` and `at` find tags only in languages that have them |
| Macros, registers, marks, `.`, counts | `q`, `@`, `@@`; named, appending, numbered, `-`, `.`, `:`, `/`, `+`, `_`; `m`, `'`, `` ` ``. `P` and `gc` leave the cursor where Neovim does, which is ours |
| `:s` with ranges | `%`, `'<,'>`, line numbers, `g`, `c`, `i`, and `&` for the match (ours); also `:g`, `:v`, `:normal`, `:sort` |
| `:w` saves the draft | at once, and says `"main.rs" 5L, 120B written`, or why not. `:q`, `:wq`, `:x`, `ZZ`, `ZQ` and their forms for all files save too, and close nothing. In a code block, which is never saved, it says that |
| Folds | `zo zc za zR zM`, ours, on CodeMirror's folding: files start with only a leading licence comment folded (`Licence, N lines`), and it has to open without a mouse; manual folds keep `N lines folded` |

**Folded code is not deleted unseen.** A command that would delete text in a closed fold opens the
fold, deletes nothing, puts the cursor back and says so. Given again, it deletes. Two things pass:
deleting the whole text (`ggdG`, `:%d`), and replacing (`:s`), which opens the fold it changes.

**Other code in the editor** comes with "Start over", "Put it in the editor", "Restore my code" and the
Undo of a message. `replaceText` (`editor/editor.ts`) changes the text from the first difference to the
last, folds only a leading licence comment again, puts the cursor on the first line below it and scrolls
to the top. The change is one step of undo, with either set of keys, and the licence stays folded after it.

**Two editors on a page.** The engine has one state for the page. Registers, macros, search history,
`:map` and what `.` repeats are shared, like buffers of one Neovim. Marks, jumps, undo, the search
and `:w` belong to the editor they were used in; the jump list is ours for that reason. Going to
another editor ends insert and visual mode in the one that is left. Marks also outlive a look at
another file.

**Read-only files** can be read, searched and yanked from. A command that would change them says
"This file is read only." and leaves the cursor alone.

Known differences from Neovim: search ignores case unless the pattern has a capital, and `*` always
does; `\u` and `\U` do nothing in a replacement; the cursor's column after a block insert, a `:s` or
a `:d` with a range may differ, the text does not; in visual line mode the cursor is drawn at the end
of the line. Not there: `:set ignorecase` and `smartcase`, window and buffer commands (`<C-w>…`,
`:e`, `:b`), spell checking, `&`, `g&`, uppercase marks that jump between files.

### Motion

The cursor glides, text scrolled by a key slides, and what a key yanked, pasted or brought back lights
up for a moment. It is all in `apps/web/src/editor/motion/`: `motion.ts` is the entry, `tuning.ts` has
every duration, speed and distance. There is no setting and no dependency.

**Only the drawing moves.** Text, cursor, selection and scroll position are where the key puts them, in
the same frame as without motion, and every key acts on that truth. After each of CodeMirror's rounds of
measuring the plugin compares where things are with where they were, and the browser plays the way
between with Web Animations. So no key waits for a motion, and an animation that is over or cancelled
leaves the real editor on screen. No frames or timers run when nothing moves.

| What | How | Time |
| --- | --- | --- |
| Cursor, up to 60 px | in one piece | within 100 ms |
| Cursor, further | the side that goes first is faster, so it stretches and catches up | within 180 ms |
| Cursor, another shape | block, bar and underline turn into each other | within 100 ms |
| Mode | one ring around the cursor that spreads 5 px and fades | 200 ms |
| Typing | the cursor stays with the text | no motion |
| Scrolling by key | text, line numbers and cursor as one. Past a screen only the last 35 % of its height slides | within 180 ms |
| Yank, paste, undo, redo | a light behind the text, held for 70 ms | 300 ms |
| Search matches | fade in | 120 ms |
| Folds | lines below move the last 28 px, opened lines fade in | 130 ms |
| Selection | its edges move with the cursor | within 180 ms |
| Popup, prompt, messages | 4 px and a fade. What leaves is a copy that keyboard and screen reader cannot reach | 110 ms in, 80 ms out |
| The keys, on `:help` | the same, in `styles.css`: the dialog belongs to the page. The code has the focus at once | 110 ms in, 80 ms out |

Rules for changes:

- Motions are springs that never swing past (`spring.ts`). A key in the middle of one goes on from the
  present place and speed; nothing queues.
- The wheel, a finger and the scroll bar are the browser's. A resize, a font or a theme moves the cursor
  at once.
- With `prefers-reduced-motion` nothing travels. Lights and fades stay.
- In forced colours the block cursor sets its own system colour, or it would be invisible.
- A key that waited over 30 ms for its turn means that the machine is behind. Then nothing moves
  until no key came for half a second, and the editor costs what it costs without motion.
- More than 60 cursors or pieces of a selection jump.
- Inside `@media`, CodeMirror's themes drop rules with `&` without a word.

`node tests/support/editor-timings.ts [checkout]` presses real keys on a file of 2,000 lines with the CPU
slowed four times. Medians of 3 to 10 runs, before and after the motion, side by side on a busy machine:

| Keys | Key to paint | 95 % | Longest task |
| --- | --- | --- | --- |
| hold `j`, 90 at 30 a second | 957 → 244 ms | 2,225 → 763 ms | 134 → 92 ms |
| hold `<C-d>`, 60 at 30 a second | 1,858 → 1,722 ms | 2,745 → 2,612 ms | 801 → 658 ms |
| typing, 15 a second | 40 → 39 ms | 81 → 85 ms | 56 → 26 ms |
| a macro of 200 steps | 16.3 → 14.5 s | | 16.2 → 14.4 s |

Slowed like this, held keys queue up with and without motion. The gain is not the motion's: Vim's rows
are now counted once for each text (`vim/folds.ts`). While motion plays, a held `j` costs about 5 ms more
of the page's CPU time at full speed, which is why it stops when keys queue up.

`measuring.ts` wraps CodeMirror's `measure`, which its types do not list: the editor must never take
what is drawn for the truth. Without that method the plugin stops and the editor works without motion.
The versions are pinned; the motion tests show whether an update still fits.

The same holds for the Vim engine, which asks where characters are and compares the answers. A slide is
set aside while it asks (`readAsItIs`). WebKit would otherwise answer each question for the moment it is
asked, and `<C-d>` in the middle of a slide would stop short.

A part of the page can also move with an editor in it, as the next question of a quiz does when it has a
program. Its clock stands still while the editor measures (`holdAround`) and then goes on as if nothing had been.
WebKit would otherwise give the editor another width at each question, in the last digits only, and CodeMirror
would measure again and again until it gives up ([#160](https://github.com/mrRedSun/umilka/issues/160)).
`tests/browser/measuring.test.ts` has the case.

### Keys that meet

CodeMirror runs all its keymaps in one handler, whatever their precedence, so Vim is put before all of
them, and the ones that move or change something are off while Vim's keys are commands. Otherwise
`Shift-Enter` or `Ctrl-]` would edit in normal mode.

- **Run and Check.** `Mod-Enter` runs and `Mod-Shift-Enter` checks, in every mode and in an open
  command line. They are caught on the editor's outer element, before anything in it. A click on the
  buttons leaves a mouse user in the editor, in the same mode.
- **Next and back.** `Alt+Enter` goes on and `Alt+Shift+Enter` goes to the step before, `⌥ Enter` and
  `⌥ ⇧ Enter` on a Mac. They belong to the keys the learner knows: Enter with `Ctrl` runs, with `Ctrl` and
  `Shift` checks, with `Alt` goes on. Going on does what the button at the bottom right does, and at the end of a
  lesson what its main button does. In a quiz it goes to the next question while there is one to go to, which is
  after a right answer. On the first step there is nothing to go back to.
  - They work in the editor in every mode, an open command line included. Tried in Chromium, neither the
    standard keys nor Vim give them a meaning in the code, but Vim's `:` and `/` lines take them for `Enter` and
    carry out what is typed. So here the page comes first: it takes them on the document before anything in
    the editor sees them (`palette/palette.tsx`).
  - On a link they stay the browser's, which opens or saves what is behind it. Behind a dialog, and while the key
    is held down, nothing happens.
  - Others would not do. `Ctrl+N`, `Ctrl+Tab` and `Ctrl+PageDown` never reach a page, `Alt+Left` and `Alt+Right`
    are Back and Forward, `Ctrl+Alt` with an arrow changes the workspace on some Linux desktops, and Option with
    a letter types a character on a Mac.
- **Next and previous file.** In an exercise with several files, `F4` opens the next file and `Shift+F4` (`⇧ F4`
  on a Mac) the one before, around the ends, with the focus in the code and the cursor where it was in that file.
  In Vim mode it ends in normal mode.
  - The page takes both keys before the editor sees them (`lesson/file-keys.ts`), so they work in every Vim mode
    and on the `:` and `/` lines without changing a file. Behind a dialog, and while held down, nothing happens.
  - With one file neither key is bound and the palette lists no file-switching action.
  - Others would not do. `Ctrl+Tab` and `Ctrl+PageDown` never reach a page, `Alt` with a digit changes the tab in
    browsers on Linux, and Option with a digit types a character on a Mac. `Alt+F4` is ignored because it carries
    the `Alt` modifier.
- **What is beside the code.** `Alt+PageDown` and `Alt+PageUp` scroll the instructions, with `Shift` too the
  output, `⌥` and `⌥ ⇧` on a Mac. `PageDown` scrolls the code, and with `Alt` what is beside it. The focus stays
  where it is, so there is no way back to take (`lesson/scroll-keys.ts`).
  - They go by seven eighths of the height that is seen, and glide. Held down, and with `prefers-reduced-motion`,
    they jump. They work wherever the focus is, in every mode of the editor, but not behind a dialog.
  - In an explainer they scroll the text and the output of the example beside it, in a quiz the question. In an
    article, where the page itself scrolls, the keys of the text scroll the page.
  - **Below 1100 px** text and code are one page, so the keys of the text scroll that page. From the code nothing
    else would: `PageDown` scrolls the code there. It matters most to whoever has zoomed in, which makes a window
    this narrow. The output still scrolls by itself, but can be out of sight. Then the first press brings it, and
    the next ones scroll it. In a text with several examples the one with the focus is meant, and without one the
    keys of the output do nothing, as with Run.
  - The page takes them before the editor sees them, as it does the keys to another step. Tried in Chromium with
    the standard keys and in every Vim mode, also with CodeMirror's bindings for a Mac: nothing in the editor uses
    them. The lists of keys of NVDA, JAWS, Chrome and macOS do not have them either. On real Windows and Mac
    computers, and with a screen reader running, they are not tried yet
    ([#21](https://github.com/mrRedSun/umilka/issues/21)).
  - Scrolling helps the eyes only. For a screen reader, and to select text, the palette has "Go to the
    instructions", "Go to the output" and "Go to the code", which move the focus.
  - Others would not do. `F6` is the browser's way between its own areas and leads to a message at the bottom,
    `Ctrl+PageDown` changes the tab, and `Ctrl+D` and the like are Vim's.
- **Completion.** The popup's keys (arrows, `Enter`, `Tab`) act only while it is open. In Vim mode
  nothing is chosen until the learner chooses, so `Enter` stays a new line; `Tab` takes the first
  word, and `<C-p>` works, as does `<C-n>` where the browser lets go of it. One `Escape` leaves
  insert mode and closes the popup; in standard mode `Escape` closes the popup.
- **Tab.** It indents the line. In Vim's insert mode it goes to the next stop of four, in normal mode
  it is `<C-i>`, and in a read-only file it moves on.
- **Input methods.** Outside insert and Replace mode, text that an input method composes never gets into the
  document, so text, selection, undo and registers have nothing to put back. No browser lets a page cancel a
  composition: the editor refuses its text, as it does dictated text, and draws the line again. A single composed
  letter is the key of that name, which is the engine's way, so `x` still deletes and `f` takes what a dead key
  makes. The `:` and `/` lines take composed text like any text field.
- **Escape.** The page never captures it. Dialogs close on `Escape` only when focus is in them.
- **Sending feedback.** `Ctrl+Enter`, `⌘ Enter` on a Mac, sends what is in its field, as in most fields of several
  lines. The keys of the lesson do nothing behind a dialog, so it does not run the code as well.
- **Back in the code.** What gives the focus back to the editor goes through the editor (`giveFocus` in
  `lib/keep-focus.ts`): the palette, the feedback dialog and the start of a page. When only the element gets the
  focus, the browser puts its cursor at the start of the code, and a key pressed before the editor has corrected
  that is typed there. In WebKit `view.focus()` leaves it so too, and `takeFocus` in `editor/editor.ts` puts it right.
- **Leaving the editor.** `Escape` then `Tab` (or `Shift-Tab`) moves focus out, CodeMirror's
  tab-focus escape. In Vim mode `Escape` in insert mode returns to normal mode; in normal mode
  `Escape` passes through and arms the escape, so from insert mode it is `Escape`, `Escape`,
  `Tab`. The editor's accessible description says so, and so does the list of keys in the settings. In
  standard mode a line in the editor says it too while the focus is there.
- **Back and Forward.** `Alt+Left` and `Alt+Right` are the browser's on Windows and Linux, also with the focus
  in the code, where an exercise begins. CodeMirror moves over a piece of syntax with them. It keeps them in
  Vim's insert mode only, and on a Mac, where it uses `⌃ ←` and `⌃ →` for that.
- **Search.** With Vim on, `/` is the only search. CodeMirror's panel does not open.
- **The palette.** `Ctrl+K`, `⌘ K` on a Mac, opens the search for lessons and actions. The editor comes
  first: the page takes the key only when nothing in the editor has used it (`palette/palette.tsx` listens
  on the document, last).
  - With the standard keys, and in Vim's normal and visual mode, it opens. Neovim gives `<C-k>` no
    meaning there. Closing it goes back to the same place, mode and selection.
  - In Vim's insert and Replace mode, in the middle of a command such as `f`, and on the `:` or `/`
    line, the key stays Vim's on Windows and Linux. There it begins a digraph in Neovim, and whoever has
    that in their fingers types two letters next, which must not end up in a search. The engine has no
    digraphs, so the key does nothing, and the status line says to press `Esc` first. Without that
    the browser would take the key and jump to its address bar.
  - On a Mac `⌘ K` means nothing to Vim, so it opens in every mode. `⌃ K` stays what it is in every text
    field there: delete to the end of the line.
- **Run and Check outside the editor.** Their keys work on the whole page while an exercise is open, but not
  behind a dialog and not on a link, where the same keys open a tab. In an explainer the key of Run runs the
  example that is beside the text. Below 1100 px the examples stand one under the other, none of them is the
  one that is meant, and the key works only in their code.
- **The next error.** `F8` is CodeMirror's own key, within the open file. The list names it for the standard keys
  only: in Vim it selects what it goes to, which leaves the editor in visual mode.
- **Going to a line.** A click on an error's place, or new text from outside, ends in normal mode.
  Choosing a file with the mouse puts the learner in it; with the arrow keys they stay on the tabs.
- **Keys Chromium keeps.** A normal tab cannot intercept `Ctrl-W`, `Ctrl-N`, `Ctrl-T` (and
  their `Shift` forms), `Ctrl-Tab` or `Ctrl-PageUp`/`PageDown`. So insert-mode `<C-w>`
  (delete word) closes the tab; use `Ctrl-Backspace`. `Ctrl-V` is not reserved: in Vim mode it starts
  visual block, so paste with `Ctrl-Shift-V` or `"+p`. On macOS the browser's shortcuts use `Cmd`,
  so `Ctrl-W` reaches Vim there.
- **Keys the page names.** `lib/keyboard.ts` is the only place that spells them, and
  `components/keys.tsx` the only one that draws them: `Ctrl+Shift+Enter`, or on a Mac `⇧ ⌘ Enter`,
  which a screen reader hears as "Shift Command Enter". Which it is comes from the headers of the
  request, `Sec-CH-UA-Platform` first and then `User-Agent`, and travels with the visitor that the root
  route loads. So the first HTML is right and the browser starts from the same value. iPad and iPhone
  count as Mac. Unknown means `Ctrl`. Vim's own keys are `Ctrl` on a Mac too:

  | Action | Windows, Linux | Mac |
  | --- | --- | --- |
  | Run, Check | `Ctrl+Enter`, `Ctrl+Shift+Enter` | `⌘ Enter`, `⇧ ⌘ Enter`; `Ctrl` works as well |
  | Next step or question, step before | `Alt+Enter`, `Alt+Shift+Enter` | `⌥ Enter`, `⌥ ⇧ Enter` |
  | Next and previous file, in an exercise with several | `F4`, `Shift+F4` | `F4`, `⇧ F4` |
  | Scroll the text beside the code | `Alt+PageDown`, `Alt+PageUp` | `⌥ PageDown`, `⌥ PageUp`; `fn ↓` is PageDown on a laptop |
  | Scroll the output | `Alt+Shift+PageDown`, `Alt+Shift+PageUp` | `⌥ ⇧ PageDown`, `⌥ ⇧ PageUp` |
  | Search lessons and actions | `Ctrl+K` | `⌘ K` |
  | Search, standard keys | `Ctrl+F` | `⌘ F`; `Ctrl-F` moves the cursor there |
  | Suggest a word, standard keys | `Ctrl+Space` | `⌃ Space` |
  | Paste, Vim | `Ctrl+Shift+V` | `⌘ V` |
  | Delete a word, Vim | `Ctrl+Backspace` | `⌃ W`, `⌥ ⌫` |
  | Clear the search marks, Vim | `Ctrl+L` | `⌃ L` |

  macOS takes `⌃ Space` for itself when it switches between keyboard languages with it, and then the
  list says what works anyway: words come up while typing. CodeMirror also binds `Alt-i` and ``Alt-` ``
  on a Mac, but there Option turns those keys into dead keys or other characters, which its keymap
  does not match, so the list does not name them.
- **Work survives a closed tab.** Every change is written at once to a per-step crash buffer in
  browser storage. The draft goes to the server one second after typing stops, and at once on
  `:w`, Run and Check. While Vim is in insert mode, or while a save is pending or has failed,
  the page holds a `beforeunload` handler, so Chromium asks before closing. If the tab closes
  anyway, reopening it restores the newer of the server draft and the crash buffer; only the
  undo history is gone.
- **One program saves a draft** (`lesson/workspace.ts`, [ADR 0008](adr/0008-router-loaders-own-server-data-effect-owns-what-waits.md)).
  It sends one save at a time and tries a lost one again after 2, 5, 15 and then every 30 seconds.
  Typing on ends the pause, never a save that is under way.
- **What an answer means for the next save** is decided in one place (`lesson/save-problem.ts`). No
  answer and "signed out" are tried again by themselves, so a learner who signs in again in another tab
  need not touch this one. Files that are refused wait for a change. A step that is no longer there, or
  an account that may not save, ends the tries: the page says so, typing on is kept in the crash buffer
  only, and opening the exercise again or reloading the page asks once more. If the step is gone, the lesson
  then opens at the first step that is not done. The code stays in browser storage, and no page shows it.
- **Two sides with something new.** A lesson that is loaded again brings the server's draft to an
  exercise that is still open in memory. A draft older than this page's last save changes nothing, and
  cursor and undo history stay. A newer one is shown. If this page has changes that are not saved, the
  later of the two by their clocks is shown, and "Restore my code" switches between them. The same
  holds when an exercise is opened with a crash buffer that was never sent.
- **Code that is too large.** The browser asks the technology's SourcePolicy before it saves, runs or
  checks, so files over the limit are not sent, and the page and `:w` name the limit. They are tried
  again after a change. The crash buffer keeps them whatever their size. If browser storage is full or
  blocked, the page says that closing it loses them.

### Tests

`pnpm check:browser` presses real keys on the app's own editor, in Chromium, Firefox or WebKit
(`TEST_BROWSER`). What a test cannot do in an engine is skipped there, with the reason beside it.
`tests/browser/vim-keys.test.ts` has about 190 rows of text, keys and result, for motions, operators,
text objects, repeating, registers, visual mode, search and `:s`; `¦` marks the cursor.
`tests/browser/compose.test.ts` composes text in every mode. `tests/browser/vim.test.ts` has the rest, and
`tests/browser/mac-keys.test.ts` presses every key that is named for a Mac, in an editor that believes it runs
on one. Both have the cases of `Ctrl-K`. What to expect comes from Neovim's
documentation. These rows are the contract:

| # | Buffer | Keys | Expect |
| --- | --- | --- | --- |
| 1 | `fn [m]ain() {}` | `dw` | `fn [(]) {}` |
| 2 | `[l]et x = 1;` | `Y$p` | `let x = 1;let x = 1;`, cursor on the last `;` |
| 3 | `foo([b]ar, baz)` | `ci(x<Esc>` | `foo([x])`, normal mode |
| 4 | `[o]ne two` | `cwONE<Esc>w.` | `ONE ONE`, cursor on the last `E` |
| 5 | lines `1` to `5`, cursor on `1` | `3dd` | lines `4`, `5` |
| 6 | lines `a`, `b`, `c`, cursor on `a` | `qaA!<Esc>jq2@a` | `a!`, `b!`, `c!` |
| 7 | lines `[a]b`, `cd`, `ef` | `<C-v>jjIx<Esc>` | `xab`, `xcd`, `xef` |
| 8 | lines `a`, `a`, `a` | `:2,3s/a/b/<CR>` | `a`, `b`, `b` |
| 9 | `x x` and `x` | `:%s/x/y/g<CR>` | `y y` and `y` |
| 10 | five lines, cursor on line 1 | `maG'a` | cursor on line 1 |
| 11 | lines `one`, `two` | `"ayyj"byy"ap"bp` | `one`, `two`, `one`, `two` after line 2 |
| 12 | `one two one` | `/one<CR>` then `<C-l>` | cursor on the second `one`; after `<C-l>` no match highlight |
| 13 | empty | `ihello<Esc>u` then `<C-r>` | empty, then `hello` |
| 14 | any | `Y` then read the clipboard | the system clipboard holds the yanked text |
| 15 | any | `:w<CR>` | `saveNow` called once; normal mode |
| 16 | any, normal and insert mode | `Mod-Enter` | Run called once; buffer unchanged |
| 17 | insert mode | `<Esc><Esc><Tab>` | focus on the next control; buffer unchanged |
| 18 | five lines, cursor on line 3 | none | the gutter reads `2 1 3 1 2` |
| 19 | insert mode | turn Vim off | buffer, cursor and undo kept; `dw` now types `dw` |
| 20 | Vim off, page loaded | none | no request for the Vim chunk |
| 21 | insert mode | try to close the tab | a `beforeunload` handler is registered |
| 22 | `let value` in insert mode, cursor at the end | `Ctrl-Backspace` | `let `; still insert mode |
| 23 | any, Vim on and off | open the page | no CSP violation is reported |

`tests/browser/motion.test.ts` looks at every frame: the drawn cursor ends on the real one, scrolling adds
up to the same place as without motion, nothing runs when nothing moves.

Rows 19 to 21 and 23 also run in the whole app (`tests/e2e/vim.test.ts`), with an exercise solved by
keyboard alone, a failed download, the setting in a second browser, and the accessibility rules with
Vim on. `tests/e2e/keys.test.ts` reads the lists of keys as a Mac, Windows and Linux get them, in the
HTML from the server and after hydration. `tests/e2e/scroll-keys.test.ts` scrolls what is beside the code
in every mode and compares the editor before and after.

## Look

The app has the look of prototype C2 (issue #10), with more accent on the code.

- **Colours** are CSS variables in `apps/web/src/tokens.css`: shadcn/ui's names for the page, `--current`,
  `--done` and `--failed` for states, each with `light-dark()`, and `--code-*` and `--syntax-*` for the code. A
  component names what a colour is for and never the colour itself.
- **A colour says a state**: gold in progress, green done, red failed. It never says it alone:
  `components/state.tsx` puts an icon and a word with it. Gold is also the main button of the dark theme,
  the cursor, and the thread from a text to its code.
- **Areas** `.on-code`, `.on-current`, `.on-done` and `.on-failed` (`styles.css`) give the variables
  other values, so what stands on them needs no variant.
- **The code** is a dark surface in both themes, the same in the editor, a quiz, a text and a picture of a
  program. On a light page it is deep indigo. On a dark page it is ink (issue #168): an indigo that is almost
  black, darker than the page, so that the words, the line of the cursor and the selection are what shines. The
  area below a short program stays dark and empty on purpose. There the line of the cursor has a gold number and a
  gold edge, a fold is a small label, Vim's normal mode is bold, and a line parts the title from the code.
- **Each theme has its set of code colours.** `.on-code` has a dark `color-scheme` on every page, so
  `light-dark()` would give a light page the ink. The second set stands once in `tokens.css`, under the variant
  `dark-page`. What only ink has, such as the gold edge, is a variable too, and transparent on a light page.
- **Words on the code** have a contrast of 4.5 or more on the bare ground, the line of the cursor, a selection, a
  match, a bracket and the gold mark (`tests/e2e/contrast.test.ts`). The line of the cursor is tinted with the
  selection's own colour, so it adds nothing where both meet. In ink, two kinds of words of the same weight also
  differ for eyes with a red-green weakness. A mark that is itself selected is the one place with less.
- **Search matches** have a gold frame and no gold ground, because Vim's gold cursor stands on them.
- **Text** has three sizes and one for code. The root size grows with the window, so everything grows
  with it. `tools/fonts/subset.py` makes the fonts from pinned official files; the OFL reserves the
  name "Mona", so the subsets are called App Sans, App Mono and App Digits.
- **Components** in `components/ui/` are shadcn/ui's on Base UI, in our tokens. A choice from a list is the
  browser's own `<select>`, so a phone shows its own picker. `:help` in Vim mode stays a native `<dialog>`: it opens within one key press and gives the focus back to the code.
- **Motion** is CSS. With `prefers-reduced-motion` nothing travels.
- **The header** (`components/site-header.tsx`) is part of the root route, so it stays while the page below
  changes, and a page that broke has it too. It has the logo, where the learner is, search and the account
  menu. In a lesson that is the course and the lesson's name, which opens the menu of its steps, elsewhere
  Home and Courses. Who is signed out has Courses alone. On a phone it is a line of its own that wraps: nothing
  in the header is ever cut off, so the button says "Account" and the menu has the name.
- **From page to page** the browser fades with View Transitions (`router.tsx`, `styles.css`). The picture
  takes no clicks, and the new page has the focus on its heading before it has finished fading
  (`lib/page-start.ts`). An exercise goes on from there into its code, see "The lesson". There is none between the steps of a lesson: the learner is at work there, and an
  editor must not be a picture for even a moment. A browser that cannot tell the two apart gets none.
  A page change asked for before React has taken over the page from the server loads at once and takes its
  place right after that (`lib/hydration.tsx`).
- **Code that does not come** makes the router load the page anew, once in a tab, because a new deployment may
  have removed the file. Safari and Firefox report the same when a page is left before its code has come, so
  such a page asks again instead and stays as the server sent it (`lib/leaving.ts`). It learns that it is being
  left from `beforeunload`, or from the Navigation API in Safari on a phone, which has no such event. What that
  leaves open: there, a page left through the address bar, and any way out before 26.2.
- **A page that is left while it starts** must not touch the next one. Safari still runs some of its callbacks, and
  `window` in them is the next page's, so Start would remove what the next page has not read yet
  (`$_TSR`), and that page would stay blank. The browser's entry (`client.tsx`) therefore ends a start only in its own
  window. A page that cannot start at all stays as the server sent it, with links that work, and the reason is
  in the browser's console. `tests/e2e/lesson-left-while-starting.test.ts` holds both.

### The lesson

`lesson.css` arranges it; the parts are in `apps/web/src/lesson/` and `steps/`. Every step stands between
the header and the bottom bar, which has the way back, "Something wrong?", the seam with a link to each step, and the
way on.
A step with work in it is a desk (`lesson/desk.tsx`): what there is to read on the left, the work on the right.
The line between the two is in the same place in all of them. A step that is only text is an article, below.

| Window | An exercise | An explainer with examples | A quiz |
| --- | --- | --- | --- |
| from 1600 px | three columns; the output has its own | the same | question and its code, then the answers |
| from 1100 px | two columns, the output under the code. The desk fills the window and each panel scrolls by itself | the same | the same |
| from 760 px | one page: background and task side by side, the code over the whole width, output and checks side by side | one page, each example at its place in the text | one page, the answers below |
| below | one page in the order of the work: task, code, Run and Check, output, checks | the same | the same |

- **One markup for all of it.** Below 1100 px the two sides dissolve (`display: contents`) and `order` puts
  their parts in a row.
- **Tab and screen readers go in the order one sees**, which is the order of the document at every width
  (`lib/beside.ts`, `tests/e2e/lesson-tab-order.test.ts` and `lesson-tab-order-text.test.ts`). The server does
  not know the width and sends the order of a wide window. As soon as the page is live, and whenever the
  window passes 1100 px, the checks with the hints and the credits are moved: beside the code they end the
  instructions, in a narrow window they come after the output (`useAfterWork` in `lesson/desk.tsx`). CSS alone
  says where they are seen, so nothing moves on the screen, and it is the same element, so folds, hints and
  the focus stay. Below 760 px the words about a compile error stand above Run and Check, and on a phone the
  name of the lesson is below the other buttons of the header. These are siblings, and React puts them in
  order. `reading-flow` was not enough: Firefox and WebKit do not have it, and in Chromium it kept the checks
  with the instructions, before the code. In a wide window the examples of an explainer keep their place in
  the text, also for Tab.
- **Feedback** (`apps/web/src/feedback/`). "Something wrong?" stands beside the way back, away from the way on:
  in words from 1280 px, as an icon with the same name below. On a phone "Back" is an arrow, which makes room for
  it. The palette has it too, after what the step itself can do, and it has no key of its own. The page has the
  button and an empty dialog. The form, its schemas and the call are loaded when somebody points at the button or
  opens it.
  - Each part of a step says what of it is on the screen (`useOnScreen`), so the dialog knows no kind of step. It
    is asked when the dialog opens. A program that still runs behind it goes on, and its later output is not sent.
  - One line in the dialog names what goes along. Text that was not sent stays for the step until the page is loaded
    anew. Text over the limit is not cut in the field: the dialog says that it is too long.
  - `step-screen.ts` cuts what is too large before it is sent, the longest first, and the server says no to what is
    larger still. The page then sends the words without the screen, so that they are never lost because of it.
- **The state of the steps** is held once, by `OpenLessonProvider` in the root route, above the header and the
  page (ADR 0008). The header's menu, the bottom bar and the step read it from there with `useOpenLesson`, so
  a passed check shows in all three at the same moment.
- **Where a step begins** is decided in `lib/page-start.ts`: at its heading, or, in an exercise, in the code, so
  that one can type at once. That holds from step to step, from page to page, from the palette and when the page
  is loaded, but only where the code is in view beside the instructions (from 1100 px), can be changed, and is
  used with a mouse: on a touch screen the keyboard would cover the task. The editor often arrives later than the
  page. It takes the focus then only if that is still on nothing or on the heading, never from the palette, a
  menu or anything else the learner has gone to. The heading is skipped, so the editor's accessible description
  begins with the title of the step. Explainers and quizzes begin at their heading: there the text comes first.
- **Panels** (`lib/panels.ts`, `components/ui/splitter.tsx`) are resized by mouse, finger, arrow keys, `Home`
  and `End`. A double click gives a panel its own size back, `Escape` ends a move, and the palette resets all
  of them. The size is a share of the room there is, kept in this browser only. A script in the head sets it
  before the first paint, so nothing moves afterwards. The limits are in `lesson.css` alone, and the splitter tells a
  screen reader the size that was measured, not the one that was asked for. It is our own module: the
  libraries write style attributes into the server's HTML, which the policy blocks.
- **Examples** (`lesson/examples.tsx`) stand in the HTML at their place in the text. In a wide window
  `lesson.css` puts them beside the text and shows one: the one the learner chose, pointed at or scrolled to.
  Tabs over the editor name them, and a button at each place in the text brings that one. Those in "More to
  explore" stay there.
- **An article** is an explainer without an example: one column from the left edge of the page, read from top to
  bottom. The page itself scrolls, so `Space` and the arrow keys work at once. Its type is larger than beside
  code and grows with the window, so a line has 65 to 80 characters wherever there is room for them. It had the
  desk of an exercise once, with the rest of the text in columns on the right, and nobody could tell where to
  go on reading.
- **Beside an article** (`lesson/lesson-side.tsx`), from 1100 px, stand the steps of the lesson with their
  state, on a ground of their own that fills the rest of the window and stays while the text scrolls. The
  credits are below them, and at the first step what one can do after the lesson is above. In the HTML all of it
  comes after the text. Below 1100 px only the credits are left, at the end of the text: the header's menu and
  the bottom bar have the steps.
- **The thread** (`lesson/thread.tsx`) goes from a link in the text (`CodeLink`) to its code, which is marked.
  The mouse, the focus and a tap bring it, and the focus also says the line to a screen reader. Below 1100 px
  there is no line to draw, and a tap scrolls to the code. A list in which every point is about one short piece
  of code becomes a table of code and meaning.
- **After the learner changed the example** the mark moves with its code. If the code was taken out,
  `editor/find-again.ts` looks for the same line, and takes it only when there is one. Otherwise nothing is
  marked, and the page says that this code is not here any more.
- **What does not compile** is said under the editor in one sentence, the compiler's first, with "Go to line
  N" beside it. The whole message is in the output.
- **A quiz** (`steps/quiz.tsx`) shows one question at a time. What there is to say about an answer is inside
  it, in a live region. Where several answers belong together it is below them, because the server does not
  tell which one is wrong. The letters A, B, C choose, except while the learner types or something is open
  over the page. A right answer comes back with the options that were chosen, so a finished quiz shows them.
- **The end of a lesson** (`lesson/lesson-end.tsx`) is the lesson's address with `?end=true`, and exists only
  once every step is done. It leads to the next lesson with something left to do, then to a skipped one
  (`LessonPage.next`). When nothing is left it says that the course is finished. There are no points,
  streaks or certificates.
- **Checks** (`lesson/checks.tsx`) are listed before the first run, each as not run, passed or failed. The
  first one that failed is open and says what was expected and what came. Of a hidden check the learner
  learns only that it failed.

| What moves | How | Time |
| --- | --- | --- |
| A check passed | a seam closes under it, one after another | 170 ms, all within 500 ms |
| A check failed | its stitches come off and fall | 480 ms, all within 540 ms |
| The step is done | the green runs from the button that did it into the bottom bar | 480 ms |
| A thread | it is drawn from the words to the code, and the mark glides from one place to the next | 240 ms |
| The next question | it comes from the right, its answers one after another | 260 ms |
| The lesson is done | the mark of umilka is sewn, and its triangle pulled in on a thread | 750 ms |

All of it moves what is already there: the words and buttons are the new ones from the first frame, a key
or a click never waits, and a new Check starts from the beginning. With `prefers-reduced-motion` nothing
travels; it fades in.

### Home and the course page

`apps/web/src/home/` and `apps/web/src/course/`. Both use the whole window. What they have in common, such as
the words for a state or a duration, is in `course/words.ts`.

- **One answer for all of Home.** `Learning.home` reads four times, however many courses there are: all progress of
  the learner, when they last saved code, which courses they have joined, and their code in one lesson. What the
  page says is worked out from that in `packages/app/src/overview.ts`, which is pure.
- **What the answer is** says which page there is (`HomePage`): `NothingJoined` has up to six courses to begin with,
  `Joined` has the learner's own courses and up to three others. A course that is not joined is never among
  the joined ones, and one that has left the catalog is in neither.
- **The card** shows the joined course worked on last. Saving code counts as work, and a finished course comes after
  the others. Of those not begun the one joined last comes first. The step in it is the first one that is not done.
- **"My courses"** (`home/my-courses.tsx`) has every joined course with its cloth, state, stitches, next step and a
  button that goes on with it. Up to six stand beside the card, and more get the width of the page below it. Where
  the contents of the first course stand depends on that too (`home/arrangement.ts`).
- **Two keys into any course.** While the focus is in that list each course shows a key, from `1` to `9` and then
  from `a`, enough for 35. It brings the focus to the button of its course, and `Enter` goes in. The keys do nothing
  elsewhere, so they take none from a screen reader or the browser. The palette finds every course too.
- **"Find another course"** and the welcome (`home/more-courses.tsx`) are the cards of the page of all courses, and
  start a course in one press. In a catalog of one course that is the main button.
- **The rows** take their columns from the room of their list, by container queries, because the same list is in a
  wide column with some courses and in a narrow one with others.
- **The code in the card** is the learner's own, or what the exercise starts with. A step without code shows what
  they wrote last in the lesson, or else its last example. A solution is never shown.
- **The server colours it** (`server/code-pictures.ts`, behind the port `CodePictures`) with the grammar the
  editor has, so the browser loads no editor for it. It takes at most 24 lines of 160 characters, cut before
  they are parsed: a learner can save much more. A screen reader hears whose code it is and in which file.
- **Progress is sewn** (`components/stitches.tsx`): SVG in the server's page, because the policy allows no style
  attribute and no `data:` image. `Stitches` comes with the numbers in words. `Seam` is the drawing alone, for the
  bottom bar of a lesson, where each piece is a link that has its own words.
- **A course of up to ten rows** is open and says what each lesson teaches. In a longer one the module to go on with
  is open, and a link to a module opens that one. From 1280 px the list of modules stays in view.
- **A high window** gets higher rows, larger code and a higher card, so its lower part is not empty.
- **"Start course"** joins the course and opens the first step that is not done, in one press. Somebody who has
  joined has the way on in its place, and "Leave course" below it (`course/use-enrolment.ts`). Leaving asks first,
  keeps code and progress, and "Start course" brings both back. The focus goes to the card then. The palette has
  whichever of the two the page has. A lesson opens by its link without joining, and the first work saved there
  joins ([ADR 0011](adr/0011-enrolment-is-stored-and-work-in-a-course-joins-it.md)).
- **Who is signed out** sees the course without a state, and signing in leads back to it. The credits are
  below the lessons, and a link at the top of the page leads there.

### The page of all courses

`/courses`, in `apps/web/src/routes/courses/index.tsx`. Public; what the learner joined and did is only in their own
answer.

- **One read for all of it.** `Learning.courses` reads three times, however many courses there are, and works out the
  states and the order in `packages/app/src/overview.ts`: joined and unfinished ones first, the last worked on at the
  top, then those not joined, then the finished ones. For a visitor it reads nothing.
- **A card** (`course/course-card.tsx`) has one main action and, as its title, a link to the course page that covers
  the rest of it. It takes the room its list gives it, by a container query, so any page can use it. Its cloth has the
  colour of the state, and the state is always an icon and a word too. The pattern (`course/ornament.tsx`) is cross
  stitch worked out from the id of the course, so a course needs no picture and always has the same one.
- **The list** (`course/course-cards.tsx`) is the same on Home.
- **Up to six courses** fill the window at every width, and a high window makes them higher. From seven on there are
  filters (`course/choice.ts`): the learner's own, each technology when there are several, and a text field. The page
  has every course already, so a filter asks the server nothing. The address has the choice: going back undoes it, a
  link can be sent, and it works as a form and links before any script has loaded.
- **A left course with work in it** is "Not joined" and says how many steps are kept. Leaving is on the course page
  alone.
- **Starting** is one function (`course/start-course.ts`) for the card, the course page and the palette. The server
  answers a join with the step to begin at, so a page that is out of date leads to the right one too.

### Account, settings and admin pages

- **Sign-in, invites, setup and resets** share `account/entrance.tsx`: the form on the left, and what umilka is on
  the right. On a phone the form comes first. Signing in begins in the first field, unless there is a problem to
  read first.
- **Settings, credits and "What's new"** are pages of sections (`components/sectioned-page.tsx`): what a
  section is about on the left, what one does there on the right. From 1280 px the list of sections stays in
  view. A field stays as wide as what one types into it, and the page is as wide as the window.
- **What's new** (`/changes`, public) has every version with its day and what a learner could notice in it.
  The one that runs says so, and the footer names it and leads there. Nothing else ever speaks of a new
  version: no popup, no mark, no count. The text is [CHANGELOG.md](../CHANGELOG.md), whose rules are in
  [RELEASES.md](RELEASES.md#say-what-is-new). The build reads it into the server's half (`vite.config.ts`), so
  no script holds it, and only this page's own answer does. What is in no release yet is shown in development
  alone.
- **Who has joined what** is on three admin pages: a column of the users with a page for each of them
  (`/admin/users/<id>`), and `/admin/courses` ("Course progress") with a page for the learners of each
  course. `Administration` reads for them through the port `LearnerReports`, whose every method is one
  query or two, however many learners and courses there are, and counts in `packages/app/src/report.ts`
  with the functions of the learner's own pages. The numbers are of the courses in the catalog. A course
  somebody has left is not counted and is still shown, with the day they left. What the browser gets is
  only what stands on the page: no step, so no code, answer or check result. The pages change nothing.
- **The admin lists** (`admin/table.tsx`) are tables from 1024 px. Below that every row is a card with the names of the
  columns in it, so every action is in view and nothing scrolls sideways. It is one piece of HTML with table
  roles, so a screen reader hears a table at every size.
- **What takes something away asks first.** Disable, Make a learner, Turn off codes, Revoke, Unlink, and turning
  off one's own two-step sign-in, which asks for a code. The answer that changes nothing comes first and has the
  focus. Such a button is red and never the main one. A screen has one main button at most.
- **What an admin's action came to** stays in view at the top until it is closed or the next one, because it can
  be a link that is shown once. When the server gives no answer, the list stays as it is.
- **The keyboard keeps its place** (`components/ui/focus.ts`). When the button that was pressed is gone afterwards,
  the row or section it was in has the focus.
- **The palette** offers what these pages can do. What takes something away asks there too.

**Forms** are our own (`components/form.tsx`, about 230 lines with the field). A field is checked when it is left
with something in it, and all of them when the form is sent. The words go as soon as the text is right. After a
refusal the focus is on the first field with a problem. We tried TanStack Form 1.33.6 and left it out:

- What is typed before the page is live was shown in its fields and sent as nothing. Our fields hold their own
  text, and the form reads it when it is sent.
- It would add 13.7 kB (gzip) to what the router loads already. The largest form here has three fields, and none
  depends on another. It is worth another look for a form with lists of fields or fields that depend on each other.

**What is filled in before the page is live counts.** While React takes a page over it leaves `checked` and `value`
as the browser has them, so a field that holds its own state loses nothing: those of the forms and of the admin
lists. State in React has to be told. For the answers of a quiz `useTickedEarly` (`lib/hydration.tsx`) does that,
and a stored right answer wins. An input whose state React holds needs the same when the server sends it, and so
does a fold: the course page takes over the modules folded or opened by then (`course/course-contents.tsx`), and
one folded by then stays folded also where the address leads to it.

### The palette

`apps/web/src/palette/`. One field finds the pages, lessons and steps of the learner's courses, the theme,
signing out, and what the open page can do.

- **What it finds is data.** `getContents` gives the names of all lessons and steps of the learner's courses
  to whoever may learn, without progress but with which courses are joined. It is asked when the palette first
  opens, again after a course was joined or left, and not at all for somebody who is signed out. The
  admin pages are listed for admins only; the pages themselves check again.
- **What a page can do** it says itself, with `usePageActions`. The palette knows no kind of step. An exercise with
  several files has "Open greet.rs" for each that is not open, which goes into its code. Every step with work in it
  has the ways to its text, its code and its output.
- **"Start course"** is there for every course that is not joined, on every page, once something is typed.
- **Nothing is listed until all of it is there**, so `Enter` never means something else a moment later. If
  the lessons do not load, the rest is listed and the palette says what is missing.
- **It is loaded when it opens.** Every page has only the key, the dialog and a plain field, which has the
  focus at once and keeps what is typed until the list arrives. No key reaches the code.
- **The list** is Base UI's Autocomplete in our own dialog, not shadcn/ui's command: that is built on cmdk,
  which brings Radix's dialog beside the one we have. Autocomplete says the active entry and the number of
  results to a screen reader, and writes no style into the server's HTML.
- **The shortcuts** are in `lib/keyboard.ts`, which already spelled them; `isPressed` is the one function
  that compares. TanStack Hotkeys had its first stable version on 2026-12-16, too young for our rule
  of two weeks, and here it would replace about twenty lines.

What holds it: `tests/browser/components.test.ts` opens every component under the real policy, by
keyboard, in both themes, before and after hydration. `tests/e2e/contrast.test.ts` measures the text in the
editor against what is painted behind it: selection, matches, current line, errors.
`tests/e2e/accessibility.test.ts` and `accessibility-steps.test.ts` do the same for the pages with axe, the
open menu and the palette included. `tests/e2e/home.test.ts`, `home-courses.test.ts`,
`home-many-courses.test.ts` and `course.test.ts` do it for every state a learner can find these pages in, at
five sizes; `tests/e2e/courses.ts` makes the long course and the several ones. `courses-page.test.ts` does it
for the page of all courses with one, three and thirty of them, and joins, goes on and filters by keyboard.
`enrolment.test.ts` joins and leaves by keyboard. `accounts-pages.test.ts`, `accounts-forms.test.ts`,
`settings.test.ts` and `admin-look.test.ts` do it for the account, settings and admin pages.
`tests/e2e/header.test.ts` and `palette.test.ts` go from every page to every other by keyboard.
`tests/e2e/layout.test.ts` measures where the parts of an exercise stand at 390, 820, 1440, 1920 and 2560 px,
and `panels.test.ts` moves the panels and loads the page again. `explainer.test.ts`, `quiz.test.ts` and
`lesson-end.test.ts` do the same for the other pages of a lesson, and read the code under the mark of a thread
from what is drawn. `pnpm check:size`, part of `pnpm check`, fails when scripts, stylesheet or fonts are over
the budget in `tools/measure-lesson.ts`.

## Web app security

- One wrapper around Start's handler (`apps/web/src/server/request-policy.ts`) does all of the
  following, before any body is parsed and on every answer, Start's own errors included. Requests
  for another host name than `PUBLIC_ORIGIN`'s get 421, which stops DNS rebinding. A body Start
  cannot read gets a bare 400.
- `apps/web/server/http.ts` is the socket: the build's files from memory, which the build has
  compressed with Brotli (`apps/web/scripts/compress.ts`), `/healthz` (200 when the database answers,
  503 while stopping), a 1 MiB body limit, bounded timeouts, and a stop that lets requests finish for
  5 s and then aborts them, which interrupts their compiles. It compresses nothing itself; the
  reverse proxy may compress pages.
- CSP on pages: `default-src 'self'; script-src 'self' 'nonce-…'; style-src 'self' 'nonce-…';
  img-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none';
  frame-ancestors 'none'; form-action 'self'`. The way to the identity provider is a navigation by
  script, so no form needs its address. No `unsafe-eval`, no
  `wasm-unsafe-eval`. The nonce is per request and passed to Start's hydration script
  and to the script in the head that applies the theme and the size of the panels.
- The worker script has its own CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'`. Every
  built file carries it; it means something only on a worker's script. Anything else that is not a
  page gets `default-src 'none'`.
- The CSP also blocks style attributes in markup. Base UI's popups do not exist in the server's HTML and
  set their place by script, which the CSP allows. Its switch would bring a style attribute, so the
  server draws a plain button that looks the same. A component that adds a `<style>` without the nonce
  cannot be used, which is why toasts are Base UI's and not sonner's. The editor replaces a selection
  itself when the learner types over it: Chromium would copy the old colour into a style attribute.
- Also: `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, an empty `Permissions-Policy`, HSTS in production.
- Content renders from the Doc tree. There is no `dangerouslySetInnerHTML`; raw HTML in
  Markdown fails the build; SVG diagrams are sanitized at build time and served as images.
- CSRF: every non-GET needs `Sec-Fetch-Site: same-origin` (or, when absent, `Origin` equal to
  `PUBLIC_ORIGIN`) and the custom header from `packages/brand`. The client adds the header to
  every server-function call.
- Public without sign-in: the page of all courses, the course page, the credits page, "What's new"
  (`/changes`), `/licenses/*.txt`, and the ways in: signing in, signing out, the setup, invite and reset
  pages, and `/api/oidc/callback`, where the identity provider sends a visitor back to. Everything else needs
  a session (or the development learner). A page without one leads to `/sign-in?to=<path>`; the path is read
  as a browser would read it, and one that leaves this site or is no page becomes `/`.
- Every call also names the learner its page was made for (a second header from `packages/brand`). If
  another learner has signed in since in the same browser, the call is refused as signed out, so one
  learner's tab never writes into the account of the next. A public page answers such a call as it
  answers somebody who is not signed in.
- A page that nobody waits for any more ends its calls, and the server stops working on them. Input that
  a contract does not take is never sent, and `call()` tells it apart from a lost connection.
- Every submit ends: a call has a time limit (30 s; 3 minutes for a compile), a form has one of its own
  (60 s) and frees its button however the call ended, and leaving for another page says so when that
  page does not come.
- Logging: method, route id, status, duration and request id. Never raw URLs, query strings,
  cookies, bodies, tokens or codes. Secrets are `Redacted` in types, so a stray log prints
  `<redacted>`.

## Accounts and auth

Adapted from redrop ([ADR 0007](adr/0007-auth-adapted-from-redrop.md)).

- Accounts are invite-only, with roles `admin` and `user`. A start with no admin logs a one-time
  setup URL; every such start makes a new one and ends the one before. Invites (with a role) and
  password resets are one-time links too. Links are stored hashed, expire (invite 7 days, reset 1
  hour, setup 24 hours), are consumed by one `UPDATE … RETURNING`, and carry the token in the URL
  fragment so it never reaches server logs, proxies or `Referer`; the page posts it. A new reset link
  ends the account's earlier one, and a password change ends them all.
- Admins work at `/admin`: who has joined which course and how far they are (to read only, and every
  account page says so), users (disable, enable, change the role, a reset link, TOTP off), invites (make
  one with a role, list, revoke) and the audit log. For everybody else these pages do not exist. A link is shown
  once. Their data and actions are in `apps/web/src/admin`, apart from the markup.
- Disabling a user ends their sessions and deletes the unused links they made. No admin action may
  leave the site without an admin who can get in: disabling, unlinking or making a learner of the last
  one is refused, in the transaction that would do it. "Can get in" follows the configuration: where
  admins need single sign-on, only an admin with an identity at the configured issuer counts.
- A role changes in the account somebody has, so progress and sessions stay. The next call sees the new
  role, because every call looks the session up again. Taking the role away deletes the unused links that
  person made. Where admins need single sign-on, only somebody with an identity at the configured issuer
  can be made one: an admin with a password session may not link, so the link has to come first. An admin
  who has just lost the role cannot give it to anybody, not even with a call that was already under way.
  The page offers no role change and no disabling for one's own account.
- The server's owner has `pnpm accounts` (`apps/web/scripts/accounts.ts`), which runs the same service
  and store code on the server's database, also while the app runs. It has no such limits, and is the
  way back when no admin can get in: `pnpm accounts invite --admin`. `pnpm feedback`
  (`apps/web/scripts/feedback.ts`) reads and closes what learners say is wrong, in the same way.
- Password sign-in, in this order: a name that fails the username rule is refused before any limiter
  or query; the network's budget (30 at once, then 2 a minute; one IPv4 address or one IPv6 /64); the
  account's backoff (5 free failures, then 1 s doubling to 15 min, forgotten after a day), applied to
  unknown names too and charged before the hash check; one argon2id hash, of a password nobody knows
  when there is no such account; TOTP when enabled (5 wrong codes per account per hour; a code is
  accepted once, by compare-and-set on the last accepted step). The session opens only if the account
  is still the one that was checked: same password, same TOTP, not disabled. Every refusal reads the
  same.
- argon2id with 64 MiB, 3 passes and 1 lane, about 0.2 s of a CPU, from Node's OpenSSL. At most 2
  hashes run and 32 wait; after that the answer is "try again shortly". A hash is not interrupted when
  its visitor leaves, or leaving would free a slot that is still busy. Passwords are 10 to 256
  characters, compared after Unicode NFKC.
- TOTP is RFC 6238 with SHA-1, 6 digits and 30 seconds, one step either way. The secret is sealed with
  AES-256-GCM under `SECRET_KEY` and bound to its account, so it opens in no other row. The QR code
  is drawn in the browser as one SVG path, which the CSP allows. Turning TOTP on or off takes a code.
- A reset does not turn TOTP off: whoever has the link but not the authenticator sets a password and
  is then asked for a code. Without TOTP a reset signs in.
- Single sign-on is OpenID Connect: authorization code with PKCE (S256), by `openid-client`
  (`packages/infra/src/oidc.ts`). The ID token's signature is checked against the issuer's published
  keys, though it comes over TLS, and so are issuer, audience, expiry and nonce. State, nonce, PKCE
  verifier and what the visitor wanted are in a `__Host-` cookie for 10 minutes, sealed under
  `SECRET_KEY`, so the server keeps nothing. The cookie is spent on the way back, whatever comes of it.
- The app asks for the scope `openid` and reads the claim `sub`, nothing else. Identities are keyed by
  (issuer, subject), one of each issuer for an account, and linked only from the settings or by
  accepting an invite through single sign-on. Never by email. Name and username are the visitor's own
  choice in the invite form. Somebody with no account hears the same as somebody whose is disabled.
- The app starts while the issuer is down. It asks for the issuer's metadata at the first sign-on and
  keeps it for an hour, or until something fails, so new keys are found at the next try.
- A single sign-on does not ask for our TOTP code: a second factor is the provider's to ask for.
- Unlinking ends the account's other sessions that began with single sign-on. The last way into an
  account cannot be unlinked. Identities of an issuer that is no longer configured stay listed.
- With `PASSWORD_LOGIN=false` nothing about passwords exists: no form, no reset link, no TOTP.
- Sessions: 32 random bytes in a `__Host-` cookie (Secure, HttpOnly, SameSite=Lax), stored as
  SHA-256, 30 days, with the sign-in method. Signing in always makes a new one and ends the one the
  browser brought. Linking keeps the method, so only a real SSO sign-in yields an SSO session. With
  `ADMIN_REQUIRE_SSO` (default true, forced in production), admin capability needs an SSO session,
  admins link or unlink identities only from one, and an admin's account cannot begin with a password:
  the setup link and invites for admins lead to the identity provider.
- A password change ends the account's other sessions; a reset ends all of them; disabling a
  user ends all of them. Each is one transaction with the change. A password change has a backoff of
  its own, so a stolen session is no place to guess the password.
- A session that ends during an exercise costs nothing: a line on top of the page says so without
  taking the focus, the code stays in the browser's crash buffer, which is kept per learner, and
  signing in leads back to the same step. Signing in and out load a new page, so nothing one learner
  loaded stays in memory for the next.
- Recheck: `Auth.authorize(token, capability)` runs on every server-function call after the
  body is decoded. It is a short read and never holds a write transaction, so a slow compile
  never holds SQLite's write lock.
- Rate-limit tables are bounded LRU maps in one process, 10,000 keys each, one table per limit, so a
  flood of one sort of key never makes another forgotten; keys over 64 bytes are stored as their
  SHA-256. Client addresses come from `TRUSTED_PROXIES` and `TRUSTED_PROXY_HOPS`; the socket address
  otherwise.
- Admins search users by any part of a username or name, and filter the audit log by a whole username, as
  the one who acted or the one it was done to, and by action. A username on the users page leads to that
  person's log. Search and filters are in the address (`q`, `user`, `action`), so a reload, "back" and the
  links between pages keep them. Both run in SQL. The search is a `GLOB` with both cases of each letter,
  because SQLite's `LIKE` knows the case of a to z only; every character stands for itself, `%` and `_`
  too. It reads every account, which took 1.4 ms for 5,000 when measured. The log's filters have indexes.
- `apps/web/src/admin/filters.tsx` takes what is typed to the address 0.3 s after the last key, or at once
  with Enter. The router gives up a page nobody waits for, so an older answer never replaces a newer one.
  The number of matches is a status line, which screen readers read out when it changes.
- The audit log holds the action, who, about whom, the network (/24 or /64) and a closed set of
  details, for a year. A name that no account has is not written down: it may be a password typed in
  the wrong field.
- The services: `Auth` (`authorize`, `whoami`), which every transport needs; `Accounts` (sign-in,
  links, password, TOTP, sessions), which only the account pages use; `SingleSignOn`, which exists only
  when an issuer is configured; `Administration`, whose methods take an `Authorized<"admin">`; and
  `AccountsOwner`, which only the command uses.
- `/settings` is the learner's one page about themselves: the editor and, with accounts, sessions,
  linked identities, password and TOTP. How these pages look is in "Look".

### Without accounts: the development learner

For work on lessons and the editor, `AUTH_MODE=dev-learner`
selects `DevLearnerAuthLive` (`packages/app/src/auth-dev.ts`): every request is one fixed
learner, `dev-learner`, with or without a cookie, granted `learn` and `compile` only, never
`account` or `admin`. Its user row is created on first use, so progress, drafts and settings
use the real tables. `Accounts` is not provided in this mode, no account page exists, and the settings
show the editor alone. `pnpm dev:stack` uses this mode unless told otherwise. To go on with its
progress in a real account, give it a password: `pnpm accounts reset dev-learner`.

It cannot reach production. The configuration rejects `AUTH_MODE=dev-learner` with
`APP_ENV=production` before any Layer is built, and the Layer itself fails when given the
production environment. `AUTH_MODE` defaults to `accounts`, so a missing variable never opens
the app. Every service takes `Authorized<C>`, so the two modes differ in one Layer of the
composition root (`AuthByMode` in `apps/web/src/server/runtime.ts`) and in no service.

### Registering the app at a provider

[DEPLOY.md](DEPLOY.md#3-the-identity-provider) has the values. `OIDC_ISSUER` is the issuer as its own metadata names
it. A second factor for admins is a rule at the provider. A certificate of a private CA is trusted through Node's
`NODE_EXTRA_CA_CERTS` ([how](OPERATIONS.md#an-identity-provider-with-a-private-ca)).

## Licences and credits

The Rust course adapts Comprehensive Rust: code under Apache-2.0, prose and images under
CC-BY-4.0 (its README; the per-file SPDX headers agree; its `src/credits.md` still says
Apache-2.0 for everything, a discrepancy NOTICE records). Neither licence depends on
whether anyone profits. COURSE-FORMAT.md, "Attribution and licences", is the author's rule
set; this is how the platform meets it.

- **Licence texts.** Unmodified copies of both upstream licence files and of the fonts' licences are
  in `LICENSES/`, copied into the image and served at `/licenses/<name>.txt`, with the licences of the
  npm packages in the browser bundle at `/licenses/browser-packages.txt` and one file for each part of
  the two images.
- **Code headers and change notices.** Adapted code keeps its complete upstream header and
  carries a change notice; original code says so. `content validate` fails otherwise;
  `content upstream` checks "Unmodified" claims byte for byte against the pinned commit.
- **Attribution where learners read.** Below every step of an adapted lesson one line names the work, its
  creator, the licences linked to their texts, and that it was changed. "What changed" under it opens the
  rest, which is in the page from the start: each page's copyright notice, a link to the page at the pinned
  commit, a pointer to the licences' disclaimers of warranties, what we changed, and which steps are
  original. The course page shows all of it at once. The data comes from `course.yaml` and each lesson's
  `adaptedFrom` (`LessonPage.attribution`).
- **No endorsement.** Course pages and the credits page say this is an independent
  adaptation, not affiliated with or endorsed by Google. No Google or Rust logos.
- **No extra restrictions.** The product's terms and its own licence, when chosen, exclude
  content under `courses/` that carries its own licence.
- **Credits page** (`/credits`, public): Comprehensive Rust and its contributors with the
  details above, both licence texts, and the open-source software we distribute: the npm
  packages in the browser bundle (Vite's `build.license` writes their licence file at build
  time; minification keeps legal comments), fonts (Mona Sans, Mona Sans Mono and Handjet, OFL-1.1, subsets under names of
  our own) and icons, shadcn/ui, whose components we changed, the Rust standard library
  compiled into every program learners download, and everything in the two published images.
- **Notices of the images.** `tools/notices` makes one list for each image while it is built, from the
  package databases, lock files and licence files of the pinned versions. A part without a licence text,
  or a file that belongs to no part, fails the build. The app's image takes the compiler's list from the
  same build (`docker-bake.hcl`), so both are of one commit. The source code that the GPL, LGPL and
  MPL ask for is published next to the images ([RELEASES.md](RELEASES.md#whose-work-is-in-the-images)).
- **Dependencies.** CI checks every dependency's licence against an allowlist of permissive
  licences; anything unknown or copyleft fails until a person decides.

## Persistence

SQLite under `DATA_DIR`, WAL, `foreign_keys=ON`, `STRICT` tables, epoch-millisecond times.
Migrations are numbered Effect programs run at boot in a transaction. They only add, so the previous
version can use the schema of the next one ([the rule](OPERATIONS.md#migrations)). Full DDL: `packages/infra/src/migrations/0001_init.ts`; `0002_accounts.ts` adds the
indexes that let expired sessions and links be deleted whenever a new one is made,
`0003_single_sign_on.ts` the rule of one identity of each issuer for an account,
`0004_audit_filters.ts` the indexes behind the filters of the audit log, `0005_enrolments.ts` the table of
enrolments, with everybody who had worked in a course, `0006_enrolments_by_course.ts` the index behind the
learners of one course, and `0007_feedback.ts` the table of feedback.

| Table | Key | Holds |
| --- | --- | --- |
| `users` | id | username (unique, case-insensitive), display name, argon2id hash or null, sealed TOTP secret, TOTP enabled and last step, role, disabled |
| `identities` | (provider, subject) | linked OIDC identities |
| `sessions` | token hash | user, method (`password` or `oidc`), created, expires |
| `one_time_links` | token hash | purpose (`invite`, `reset`, `setup`), target user or role, creator, expiry, used |
| `enrolments` | (user, course) | when the learner first joined, and when they left or null; kept after leaving |
| `step_progress` | (user, course, step) | kind, kind-owned state JSON (16 KiB cap), first completed at, updated at |
| `drafts` | (user, course, step) | the learner's files (256 KiB cap, more as JSON) |
| `learner_settings` | user | Vim mode on or off; absent means defaults |
| `feedback` | id | user, course, lesson and step, when, the text (4,000 characters), what was on the screen as JSON, done at and note. A number is never given again; deleted with the account only |
| `check_tickets` | id | user, course, step, fingerprint, issued at; pruned after 24 h on insert |
| `check_attempts` | id | passed and total per check run, one per ticket; last 20 per learner and step |
| `compile_jobs` | id | user, cache key, artifact, purpose, step, outcome, cached, duration; no source; pruned after 90 days |
| `audit_events` | id | auth and admin events: action, actor, subject, network prefix, detail without secrets; pruned after a year |

Content is not in the database, so there are no foreign keys from progress or enrolments to content.
Roll-ups iterate the course index, never the rows, so orphaned rows cannot inflate totals.

**Feedback** (`packages/app/src/feedback.ts`). `Feedback.send` takes who sent it from the session and the version and
digest, the titles and the words of a quiz question from the catalog, never from the browser. The step must exist
and be of the kind the browser says, or the answer is `NotFound` as everywhere, and nothing is stored. The
titles are stored too, so feedback on a step that the course has lost can still be read. The schema
(`packages/domain/src/feedback.ts`) limits every part: 64 KiB of files, 32 KiB of a result, 32 messages. Each
says in `leftOut` how much of it was cut. Each learner can send 20 at once, then one every 30 seconds, from a budget of
their own. The command lists in the order of the course; what is on a step the course no longer has comes last.
A control character is printed as its escape (`\u001b`), and each line of a text begins with a bar, so none can pass
for one of ours. `list --json` has everything that is stored.

The artifact cache is a byte-bounded LRU on disk under `DATA_DIR/artifacts`; it is
disposable and not backed up.

## Configuration

Validated at boot by `packages/infra/src/config.ts`; a missing required value fails startup
with its name. Production refuses insecure combinations instead of warning.

| Variable | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `production` | `production` or `development` |
| `APP_VERSION` | `unreleased` | the version of umilka, which is stored with feedback and stands in the footer. The image of a release has it set. Without it the footer says "development" |
| `HOST`, `PORT` | `127.0.0.1`, 3000 | the address to listen on |
| `AUTH_MODE` | `accounts` | `accounts` or `dev-learner`; `dev-learner` is refused in production. `accounts` needs an `https://` origin or localhost, because browsers keep its cookie nowhere else |
| `PUBLIC_ORIGIN` | required | the address in the browser; requests for another host are refused; `https://` in production |
| `DATA_DIR` | `/data` | SQLite and artifact cache |
| `CATALOG_DIR` | `/app/catalog` | course bundles, baked into the image |
| `LICENSES_DIR`, `CLIENT_DIR` | `/app/LICENSES`, `/app/client` | licence texts and the browser half of the build; the app does not start without the texts |
| `NOTICES_DIR` | `/app/notices` | the lists of what is in the two images. Production does not start without them; a development build has none, and `/credits` says so |
| `SECRET_KEY` | required | 32 bytes, base64; seals TOTP secrets and the OIDC state cookie |
| `ADMIN_REQUIRE_SSO` | `true` | must be true in production; true is refused without an issuer, because no admin could do anything |
| `PASSWORD_LOGIN` | `true` | `false` needs an issuer |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | unset | all or none; required in production, refused with `dev-learner`. The issuer is `https://`, or on this machine in development |
| `OIDC_LABEL` | `SSO` | what the buttons call it: "Sign in with ..." |
| `TRUSTED_PROXIES`, `TRUSTED_PROXY_HOPS` | empty, 1 | addresses and networks whose `X-Forwarded-For` counts, and how many such proxies there are at most (1 to 8). Behind a proxy that is not listed, all visitors share one sign-in budget |
| `COMPILER_URL` | required | the address of each compile worker, with commas between them; `https://` in production, or `unix:/<path>` for the socket of one on this machine; no address twice |
| `COMPILER_TOKEN`, `COMPILER_CA_FILE` | required | one of each for all workers; the CA file only in production. A worker behind a socket has neither |
| `COMPILE_QUEUE` | 16 | how many jobs may wait in the app for a worker |
| `COMPILE_TIMEOUT_MS` | 20000 | from the moment a worker has the job; the worker itself ends one after 15 s. Above 25000 the reverse proxy has to wait longer than 60 s |
| `ARTIFACT_CACHE_BYTES` | 1 GiB | at least 64 MiB |

## Rules for code

`pnpm check` holds them, here and in CI's job `check`. Warnings fail it too. Fix the finding in the code. When a
rule is wrong for one line, suppress that rule for that line, with the reason beside it:

```ts
// biome-ignore lint/nursery/noUnsafeTypeAssertion: `measure` is not in the public type, and is looked for below
const inner = view as unknown as Measuring
```

| What fails | Held by |
| --- | --- |
| a `switch` without a `default` that misses a case of its union | `tools/types.ts` |
| a promise that nobody awaits or whose failure nobody handles; one used as a condition; an async function given to what drops its promise; `await` on something else | `noFloatingPromises`, `noMisusedPromises`, `useAwaitThenable`, and `tools/types.ts` |
| a cast other than `as const` without its reason | `noUnsafeTypeAssertion` |
| in `apps` and `packages`, a type claimed for an `any`: in a declaration, a `return` or an argument | `tools/types.ts` |
| a non-null assertion, and `any` | `noNonNullAssertion`, `noExplicitAny` |
| a function that a package's `exports` hand out without a return type | `tools/types.ts` |
| an error that is wrapped without its cause, thrown without being an error, or made and not thrown | `useErrorCause`, `useThrowOnlyError`, `noMissingThrow` |
| a suppression without a reason, with nothing to suppress, for a whole file or for every rule; `@ts-ignore`; `@ts-expect-error` without a reason | Biome, `tools/suppressions.ts` |
| a function that returns a value on some paths only, unreachable code, an import of a file that is not there | `tsconfig.base.json` |
| syntax that is more than types, such as `enum` or a parameter property: Node runs these files as they are and cannot strip it | `erasableSyntaxOnly` |
| an import across a layer | `tools/layers.ts` |

**Casts.** There is no list of old ones to keep. Before you write one, try a schema, `instanceof`, `satisfies`, or a type
annotation where the compiler checks it. It does not check one on an `any`, such as what `JSON.parse` returns: that is
a cast without the word. So in code that ships an `any` may not be declared, returned or passed on as a type. Outside
data goes through a schema; a library's `any` gets a check, or a cast with its reason. A cast that has to stay says why
the compiler cannot know it. Tools and tests may annotate what `JSON.parse` gives them of our own files and of the
programs they run: a wrong shape fails the run in front of whoever started it.

**`void` before a promise** says that it is left alone on purpose, because it reports its own failure. It is no way
to silence the rule: an async event handler belongs in a function that shows what went wrong.

`tools/types.ts` asks the compiler, because Biome works types out without it: Biome misses a lost
`Effect.runPromise`, an async function given to `addEventListener` or `.on`, and a missing case among errors made with
`TaggedError`. It does not follow a named async function that is given away, such as `onClick={send}`.

Tried on 2026-12-25 and left off. None of these findings was a mistake:

| Rule | Findings | Why it is off |
| --- | --- | --- |
| `noPropertyAccessFromIndexSignature` | 55 | `noUncheckedIndexedAccess` already makes each of them possibly `undefined`. This one only asks for `env["PORT"]` |
| `useExhaustiveSwitchCases` | 1 | that `switch` is complete, and the rule does not know our tagged errors: `tools/types.ts` does it |
| `useExplicitReturnType` | 1874 | it cannot be limited to what a package exports: `tools/types.ts` does it |
| `noUnnecessaryConditions` | 48 | takes a ref or a field that changes for a constant |
| `useStrictBooleanExpressions` | 58 | booleans that may be absent, which read well as they are |
| `noMixedReturns` | 96 | `return refuse(…)` to leave early. `noImplicitReturns` finds the return that was forgotten |
| `noVoid` | 73 | `void` has the meaning above |
| `useAtomicUpdates` | 9 | variables that only one function writes |
| `noMisusedSpread`, `noMismatchedMapKey` | 8 | text is taken apart by code point on purpose; header names in another case are the same |
| `noUnsafeMemberAccess`, `noUnsafeReturn` | 36 | `JSON.parse` in tests and tools, and types that Biome does not resolve |
| a type claimed for an `any`, in tools and tests | 36 | `JSON.parse` of our own files and of a program's output, see Casts |
| `noUnusedLocals`, `noUnusedParameters` | 0 | Biome's own rules have both |

## Testing

| Level | What | How |
| --- | --- | --- |
| Domain | kind laws (apply idempotent and order-independent), the status table, Outdated, fingerprint stability (prose edits leave it unchanged; golden digests), registry exhaustiveness, `Principal.canAdmin` matrix | vitest and `@effect/vitest`, Schema-derived arbitraries |
| Technology | fence parsing on every info string upstream uses; check planning golden output; grading table | unit |
| Content | compiler error paths on fixture courses; practice rules (each error and warning); licence rules (missing or partial header, missing change notice, unmarked original code, lesson neither adapted nor original); lock rules; on the real courses `validate`, `check-lock`, `notice --check`, `upstream`, `verify` | CI with the compiler image |
| Accounts | the rules above on SQLite with a test clock; races between threads with a connection each, on one database file (one link, one name, one code, disabling, two password changes, linking, unlinking, the last admin); one hash of the same cost for known and unknown names; nothing secret in rows, logs or errors; RFC 6238 vectors; the QR code pinned after an outside decoder read it | vitest, `packages/infra/test/accounts*.test.ts` |
| Application | services on in-memory SQLite with a fake compiler and TestClock: admission (rate limit, single flight, cache hit skips the queue), the queue and the compile workers (turns, a full queue, workers that go and come back in the middle of a job, slots after random interruptions), ticket scoping across users, evidence rejection, two concurrent evidence writes equal the sequential result, authorization matrix (role, method, admin-requires-SSO), session ending on password change, TOTP replay, link single use and expiry, backoff |
| Single sign-on | against an issuer of our own (`packages/infra/test/issuer.ts`): the good flow; wrong state, nonce, audience, issuer and signature, an expired token, a code used twice, new keys, an issuer that is down, silent or wrong; then linking, unlinking and invites on SQLite | vitest, `packages/infra/test/{oidc,single-sign-on,administration}.test.ts` | `@effect/vitest` |
| Web | bridge: decoding before authorization, typed errors encoded, defects opaque, every contract has a capability; CSRF (missing header, cross site); CSP snapshot; technology registries list the same ids; boot refuses `AUTH_MODE=dev-learner` with `APP_ENV=production`; the credits page and licence routes answer without a session | vitest |
| Drafts | what each answer says and whether another try is made, pauses between tries, one save at a time, what a flush waits for, a crash buffer of any size, a second device before and during an exercise | `@effect/vitest` with a test clock, `apps/web/test/{workspace,save-problem}.test.ts`; two tabs, two browsers and a step that is gone in `tests/e2e/drafts.test.ts` |
| Feedback | who sent it, what is stored, limits and the rate; the store on a file, a database of 0.4.0 with progress; the command as a program; what the page cuts; each kind of step, the server away, focus and Vim mode | `packages/infra/test/feedback*.test.ts`, `apps/web/test/feedback-*.test.ts`, `tests/e2e/feedback.test.ts` |
| Editor | the Vim tables above, undo steps, folds, two editors, the clipboard and its absence, the unload guard, motion | real keys in Playwright's Chromium, Firefox and WebKit, `pnpm check:browser` |
| Runner | browser executor in a real browser: a trap fails one check only, a timeout replaces the worker, output before a timeout is kept, the output cap stops the instance, a third timeout in a row waits, stack overflow and out of memory are explained, the memory cap; Node executor on the same committed fixture `.wasm`, which the sandbox suite rebuilds and compares | vitest with Playwright's three engines, `pnpm check:browser` |
| Sandbox | escape suite against the nsjail and dev jails: file reads, environment, macro bombs, huge statics, many files, path tricks, network probes; each must fail closed or be a listed dev-only leak; the harness, `verify` and the profile with the real compiler; for nsjail also system calls and broken jails | `pnpm check:sandbox` and `pnpm check:nsjail`, CI jobs with Docker, neither privileged |
| End to end | from phase 4, as the development learner: lesson, run, failing check, fix, pass, course tally; quiz with retry; reveal; content edit making a step Outdated; attribution footer present; a CSP violation fails the test. With accounts: setup link, invite, sign-up, an exercise, sign out, TOTP, reset, a session that ends in the middle; every server function and route, read from the build, against no session, a forged, an expired and a disabled one, a user and an admin, each with a password and with single sign-on, and with and without `ADMIN_REQUIRE_SSO`. Single sign-on and the admin pages in a browser, against the same issuer | `pnpm check:e2e`: Playwright against the built app and the dev compose stack, an app and a browser per test file and one sandbox for all; also the raw traffic, accessibility rules, shutdown and refused boots. WebKit takes no `Secure` cookie over http, so for it alone the app is behind https with a certificate made for the run (`tests/e2e/https.ts`). Chromium runs every file; CI runs Firefox and WebKit on what a learner does in a lesson |
| Deployment | the image as `deploy/app/compose.yaml` starts it, with a filled-in `.env.example`, a proxy in front, https to an issuer and to the nsjail compiler's own https: what the container may do, a lesson, a restore into an empty volume, an upgrade to a build with one more migration and the way back, the backup unit under the host's systemd with a monitor that answers and one that does not, a dev-jail compiler refused, a renewed certificate, one of two compile workers stopped and killed during a compile, no secret in `docker inspect`; the lists of parts against every file of both images, and all of it on `/credits` | `pnpm check:deploy`, a CI job of its own |
| Compile machines | the commands of DEPLOY.md and COMPILE-MACHINE.md, on two fresh Ubuntu 24.04 in QEMU that reach nothing: install, restart, a second machine, a new token, a certificate that ends soon, upgrade, going back, again from nothing | `tests/compile-machine/try.sh`, a workflow that runs by hand or when `deploy/compiler` changes |
| Release | a push to registries on this machine: every tag has the scanned digest, a second run goes on, another image under the same version, a public package and a wrong password are refused; what counts as serious; versions and notes | `pnpm check:release` and `tools/release/release.test.ts` |
| Migrations | each one after the first release against the rule: nothing gone or changed, rows as they were, the previous version's writes still accepted | `packages/infra/test/migration-rule.test.ts` |
| Shutdown | SIGTERM during a compile: interrupted, job directory removed, exit within the grace period | integration |

### A slow machine

No end-to-end test may depend on how soon a page comes alive: a slow machine makes the suite slower and nothing
else. So `visit`, and each `goto`, `reload`, `goBack` and `goForward` that loads a new document, waits until the
page is alive (`live` in `tests/e2e/app.ts`), and so does `heading`, after a link or a form that loads one. A test
that means to act before says what it waits for, with `waitUntil`.

To try it, `TEST_LATE_START=1500 pnpm check:e2e` starts React 1.5 s late in every page
(`tests/e2e/late-start.ts`). A test that passes only without it acts before the page listens, or takes what the
server sent for the live page.

### The pipeline

`.github/workflows/ci.yml` runs all of this for a pull request, and is laid out to answer fast. GitHub runs 20
jobs at once for this account, so a full run has 20 jobs side by side, of about the same length.

| Job | What it does | Machines |
| --- | --- | --- |
| `plan` | asks `tools/ci.ts` which of the others the change needs. A few seconds | 1, before all others |
| `compiler` | builds the two stages of the compiler's image that four jobs share. Only when a file they are made from changed | 0 or 1, before those four |
| `check` | `pnpm check`: formatting, lint, `tsc`, tests with the layer test, content, licences, advisories, the web build. Also `shellcheck` and `pnpm content upstream` | 1 |
| `sandbox` | the escape suite, the harness and `verify`: with the dev jail and then nsjail's bombs and broken jails on one machine, the rest with nsjail and `jail:cost` on the other | 2 |
| `browser` | `pnpm check:browser` in each engine | 3 |
| `e2e` | `pnpm check:e2e`: every file in Chromium, in six parts; what a learner does in a lesson in Firefox and in WebKit, in two parts each | 10 |
| `deploy` | `pnpm check:deploy`, in three parts | 3 |
| `images` | both images as a release builds them, the scan, and the push to a registry of its own | 1 |
| `result` | the one answer for the run: red when a job or a part failed, was cancelled, never started, or was skipped without the rule having said so | 1, after all others |

`tools/ci.ts` leaves a job out only when it is certain; the weekly run has all of them. A release builds its images
and leaves out the rest when one full run passed it all with the same files
([RELEASES.md](RELEASES.md#what-a-release-takes-over)). A draft
runs `check` alone. `tools/ci.test.ts` holds the workflow to all of this.

**Parts.** `tests/support/parts.ts` says how long each file of `e2e`, `browser`, `deploy` and `sandbox` takes.
The longest start first, and the parts of `e2e` and `deploy` are even. `--shard=1/6` runs one part. Vitest's
own split goes by a hash and leaves the parts far from even.

**To add a test file**, put it next to the others of its suite. It is in a part at once, and counts as half a
minute. After its first run in CI a notice on the run says how long it took, and which other times are out of
date: write them into `tests/support/parts.ts`. A file in `e2e` that takes over a minute makes its part long,
however the others are dealt out, so cut it in two. Firefox and WebKit run the files whose names contain one
of the words in the job's matrix. A new directory of tests needs a line in `tools/ci.ts`; without one its
files start everything.

**What is kept.** The action `.github/actions/prepare` gets three things from GitHub's cache: pnpm's packages,
the browsers with their system packages (`tools/ci/browser.sh`), and the two stages of the compiler's image
(`tools/kept-compiler.ts`). The name of each is made of all that it depends on, so an old one is never taken
for a new one, and a job that finds none makes its own. The files that the stages are made from are read from
the Dockerfile, not listed a second time. The scanner's database is not kept: `images` fetches the newest on
every run, while it builds. A release and the weekly run build the images from nothing. The suites on a release's
finished images take the browser and the compiler's stages from the cache of `main`; no stage from there is published.

**Who may write to the cache.** What a pull request writes, from a fork or not, GitHub shows to that pull
request alone. `main` and a release read only what a run of `main` wrote, which is what
`.github/workflows/keep.yml` is for: it fills the cache of `main` after a merge that needs it, and once a day.
So no workflow here may use `pull_request_target` or `workflow_run`, which run with the rights and the cache
of `main`.

## Deployment

- App host, Docker Compose (`deploy/app`): `app` (distroless Node 24 pinned by digest, uid 10001, read-only
  root, tmpfs `/tmp`, volume `/data`, all capabilities dropped, `no-new-privileges`, health
  check `/healthz`, `stop_grace_period: 30s`) behind the existing reverse proxy. Course
  bundles, `LICENSES/`, NOTICE and the licences of every npm package in it are baked into the image. The
  server is bundled, so the image has no `node_modules`: 59 MB to pull.
- One or more compile workers, each a VM on Proxmox (own kernel; one core, 1 GiB, 8 GB of disk;
  [why](COMPILE-MACHINE.md#why-this-size)): Docker Compose `compiler`
  (multi-stage image with rustc, `rust-lld`, the `wasm32-wasip1` target and nsjail from a pinned
  commit; no cargo, no docs, no host standard library, no shell: 227 MB to pull and
  about 625 MB unpacked, of which rustc and LLVM are 325 MB and the target's libraries 106 MB). Proxmox firewall: inbound from the app host
  only, outbound denied; its updates and images come from the app host over ssh
  ([COMPILE-MACHINE.md](COMPILE-MACHINE.md#how-updates-and-images-get-in)). The service speaks https with a certificate of a private CA that the app pins;
  its key and the bearer token are compose secrets ("Production sandbox").
- Or all of it on one machine, for learners the operator knows: `deploy/app/one-machine.yaml` over the two compose
  files above, with a Unix socket between app and worker ("Production sandbox").
- Images are built, scanned and pushed to private GHCR only by GitHub Actions, after every
  check passes, tagged with the version and the commit SHA. Compose files reference digests. A tag on
  `main` starts it ([RELEASES.md](RELEASES.md)).
- Backups: a one-shot compose service copies SQLite with `VACUUM INTO` while the app runs, every night
  from a systemd timer of the host. It has no network and no secret, so the call that tells a monitor about
  a good copy is made by the host's unit. A copy gets its name after an
  integrity check, and the newest 14 are kept. The same service restores, and refuses while the app has
  the database open.
- Upgrade order: compile workers first, one after the other (profiles are additive), then app. Rollback: the previous digest.
  The previous app runs on the new schema, because a migration only adds
  (`packages/infra/test/migration-rule.test.ts`).
- Observability: JSON logs through Effect's logger. Compile queue depth, wait, duration, which worker had a job and how many are up, cache hits,
  refusals by reason and evidence rejections by reason are lines in that log
  (`packages/app/src/metrics.ts`), so there is no metrics port to keep private and nothing to scrape.
- [DEPLOY.md](DEPLOY.md) is the way from an empty server to a first learner. [OPERATIONS.md](OPERATIONS.md) looks
  after the app: reverse proxy, backup, restore, upgrade, going back. [COMPILE-MACHINE.md](COMPILE-MACHINE.md) looks
  after the compile VMs.

## Synthesis decision

Two independent design candidates were written for this phase. A third runner failed to start
and is not counted.

- Candidate A: TanStack Start with Effect behind a ManagedRuntime; each step kind as one
  value with JSON-only generic layers; progress as kind state plus first completion, with
  Outdated derived generically; libtest checks, one instance each; content loaded at boot.
- Candidate B: Effect HttpApi server with React SSR and islands; a `FreshPrincipal` type only
  the auth service can mint; capability annotations that fail closed; content compiled to
  bundles; WASI reactor checks exporting one function per check.

A separate reviewer scored both against the same rubric and recommended A as the base, and
the synthesis agreed. A matched the owner's preferred stack, owned less infrastructure, enforced the
renderer map with the type system, and its technology port supported an in-browser runtime.
B's check trust rule required a server compile, which would have blocked a Pyodide
technology from ever completing an exercise.

Grafted from B: the `Authorized<C>` value that only `Auth.authorize` mints, with a required
capability per server function (the recheck stays a short read outside any write
transaction, unlike B); content compiled to bundles at build time instead of loaded at boot;
a Node executor so `content verify` grades with the learners' code; `compile_jobs` for the
compile audit and artifact ownership; `compile_fail=E0XXX` codes, output checks and per-check
time limits in the format; the 32-bit wasm facts table for content.

Changed from both: the check harness interface no longer exposes libtest argv in the core
(build plans and instance argv come from the technology); the server-function bridge encodes
and decodes with the same Schema on both ends, which removed A's need for `strict: false`;
the browser executor is created when a page first needs it, not at import time.

Rejected: B's islands shell (see ADR 0003); B's reactor checks (ADR 0006); B's `renamedTo`
in the lock, since ids are authored and permanent and retiring covers removal; A's
`examples/video` code, since video stays in the docs until it is built.

### What the proof found

Phase 0 compiled and ran real programs on 2026-12-22 (rustc 1.100.1, Chromium 161, the dev
container). The changes are folded into the sections above; the evidence in short:

| Question | Result |
| --- | --- |
| The compile profile | works once an invalid `--json` value is dropped and `rustc` is called by absolute path; overflow panics, `catch_unwind` catches nothing, `#![feature]` is refused |
| Test builds on stable | `--test` works with `panic=abort`; `--exact` and `--test-threads 1` behave as assumed |
| Speed | rustc 81 ms for a Run and 117 ms for a test build; under 10 ms in the browser; about 200 to 250 ms from edit to result expected in production |
| Size | 21 KB gzipped for a Run, 138 KB for a test build |
| The Fibonacci sample lesson | every claim in it matched the compiler; its slowest check took 7 ms of its 2 s |
| Limits in the browser | all enforced; stopped workers keep a core busy for about 2 s; deep recursion traps cleanly in two different ways |
| Content security policy | no violations; the page cannot compile wasm, and the worker cannot fetch or `eval` |
| Dev jail | resource limits hold; confidentiality does not |
| Vim | 30 of 31 cases match Neovim; `Y` needed a mapping |
| nsjail, other browsers, a real VM | not tested then; nsjail works in CI since phase 8 (ADR 0002) |

### Revision of 2026-12-22

After review and the owner's decisions above: practice density became a format rule with
original small exercises (COURSE-FORMAT.md, "Practice"); Vim mode was specified on
`@replit/codemirror-vim`; the phases were reordered so the lesson page comes before
accounts, with `Auth` split from `Accounts` so the development learner is one replaceable
Layer; only deterministic compile outcomes are cached; `readonly` starter files joined the
exercise fingerprint; panics checks can require a message and `verify` rejects one the
starter passes; licence compliance became checked data in the format and the CLI.

### Revision of 2026-12-23

Phase 4 built the lesson page. What it changed here, and why:

- `recall`, `withoutHiddenChecks`, null titles and digests for hidden checks: described above. The
  sketch showed a hidden check's title and message, and both can hold its values.
- A Run or Check costs one token, however many programs it needs. Charging each program let a Check
  spend its last token on one build and be refused the other, for ever.
- CSRF and headers moved from Start middleware to a wrapper, because Start answers some errors
  outside its middleware.
- A sandbox that does not answer no longer stops the boot, because lessons can be read without it. It
  is asked again before the first compile. One that answers with the wrong jail or without a
  needed profile still stops it.
- Editor settings moved from `AccountStore` to `LearningStore`, and `LearnerDirectory` is the one
  account operation that exists before accounts, so no adapter is half written.
- Progress is resumed at the first step that is not done, also when a lesson is opened without one.
- A step that waits for the server before it moves on uses `next.goAfter`. It moves only if the
  address has not changed since, so a learner who has chosen another page stays there, also while that
  page is still loading.

Phase 5 built Vim mode. "Vim mode" and "Keys that meet" above were rewritten from what the library
really does:

- Its undo is CodeMirror's: a pause while inserting made two steps of one insert. Ours follows Vim.
- `"+y` threw an error on a page without a clipboard, and lost the mode with it.
- A closed fold could lose a part of its hidden lines to `dk`.
- `o` in a read-only file left the engine in insert mode.
- Search marks could not be called off in the 50 ms before they are drawn, so they stayed after a quick
  `/word` and Escape.
- Folding commands and `<C-p>`, which this document had left out, turned out small and needed.
- A compile that a limit stopped is an answer of its own (`CompileStopped`), because "your code does not
  compile" was not true.

Phase 6 built accounts. "Accounts and auth" above says what they do; this is what changed:

- `Accounts` became three contracts more: `AccountsOwner` for the owner's command, and `SingleSignOn`
  and `Administration` for phase 7. One service with half its methods missing would have had to fail
  at run time.
- A reset link no longer signs in an account with TOTP. The sketch let the link stand in for the code.
- Store methods that act on something read earlier compare it again in the statement that writes: a
  sign-in takes 0.2 s of hashing, and the account can change meanwhile.
- Accepting a link can also say that the username is taken. Only somebody with a working link hears it.
- Node's OpenSSL has argon2id, so there is no native package for it.
- The Vim switch and the "Keys" button moved from the editors' toolbars to the settings.

Phase 7 built single sign-on and the admin pages. "Accounts and auth" above says what they do; this is
what changed:

- `form-action` in the CSP does not name the issuer: the server function answers with the address, and
  the page goes there itself.
- The sketch tied an identity to a user and nothing more. One issuer now has one identity for an
  account, so "unlink" and "the last way in" have one meaning.
- An admin's invite cannot be accepted with a password where admins need single sign-on. It would have
  made an admin who can do nothing.
- `ADMIN_REQUIRE_SSO=true`, the default, is refused without an issuer in development too.
- `openid-client` trusts TLS for a token that comes straight from the issuer. We check the signature all
  the same, because a private CA or a proxy may stand between.

## Tradeoffs accepted

- We accept self-attested exercise completion in exchange for never running learner code on
  a server; the owner has ruled out grades, certificates and leaderboards.
- We accept a JSON state column with kind-owned schemas in exchange for no migration per new
  kind; kinds must keep state backward-decodable.
- We accept Outdated counting as done in exchange for never taking earned progress away over
  an edit the learner did not cause.
- We accept two runtimes meeting at one bridge in exchange for not owning SSR, hydration and
  routing.
- We accept in-memory rate limits, in-flight maps and compile queue (one app instance) in exchange
  for no extra infrastructure on an invite-only platform.
- We accept that somebody who knows a username can keep its password sign-in waiting, 15 minutes at
  most, in exchange for guesses that stay slow from any number of networks. Open sessions go on.
- We accept that a full limiter table forgets its oldest key in exchange for bounded memory.
- We accept a release per content change in exchange for reviewed, verified content and a
  runtime with no content parser.
- We accept an extra compile for exercises with output checks (usually a cache hit from the
  learner's last Run) in exchange for checks that read like the program's real output.
- We accept recompiling a source after a cpu, memory or wall limit in exchange for never
  pinning a failure that a busy VM caused.
- We accept the library's Vim gaps ("Known differences", above) in exchange for not owning a Vim
  engine. What we do own leans on its internals, so its version is pinned and an update is a change
  to review against the key tests.
- We accept that the editor's motion leans on one method CodeMirror does not document, in exchange for
  drawing on top of an editor that is always in its final state.
- We accept that the browser keeps `Ctrl-W`, `Ctrl-N` and `Ctrl-T` in exchange for running in
  an ordinary tab; the unload guard and the crash buffer make an accidental close cheap.

## Alternatives considered

- A closed union with `switch (step._tag)` in loader, server, roll-ups and UI. Simpler to read
  at first, but Video would touch six files, each `switch` is a place to forget, and every
  layer would know every kind. The kind value concentrates that knowledge in one place.
- Effect HttpApi with SSR islands as the view layer (ADR 0003). Wins on one error model;
  loses on owned infrastructure and full page navigation.
- An append-only evidence log per learner, folded on read (ADR 0005). Clean audit story, but
  unbounded growth and a refold on every read, with the fold still per kind.
- Author-bumped revision numbers per step instead of fingerprints. Authors forget; computed
  fingerprints with the lock in review cannot be forgotten.
- Shipping quiz answer keys to the browser. Fewer round trips, but it gives up the only
  verified signal the platform has.

## Open questions and risks

- Does the chosen VM image offer what the jail needs (ADR 0002)? CI's Ubuntu 24.04 does. The jail
  refuses to start on one that does not.
- Somebody who has lost their authenticator needs the owner's command. Are recovery codes wanted?
- The two 34-minute lessons (PLAN.md, "Known exceptions"): keep, or split their exercises?
- What is the effect of TanStack Start's release cadence on maintenance? The bridge confines it;
  the dependency update workflow (phase 1) makes it visible.

## Next implementation step

Open work is in the issues: the interface overhaul
([#14](https://github.com/mrRedSun/umilka/issues/14)), the production deployment, phase 8
([#16](https://github.com/mrRedSun/umilka/issues/16)), and the Rust course, phase 9
([#23](https://github.com/mrRedSun/umilka/issues/23)). [PLAN.md](PLAN.md) has the phases.
