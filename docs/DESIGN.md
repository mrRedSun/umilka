# Design

A self-hosted learning platform in the style of Codecademy. Invited learners work through
courses in the browser: read explainers, run and edit code, solve exercises that check their
code, answer quizzes. Rust is the first technology; others must be addable without touching
the core. The whole application is TypeScript and Effect with server-side rendering.

Vocabulary: [`GLOSSARY.md`](../GLOSSARY.md). Decisions: [`docs/adr/`](adr/). Author spec:
[`COURSE-FORMAT.md`](COURSE-FORMAT.md). Build order: [`PLAN.md`](PLAN.md). The typed sketch
in `packages/` and `apps/` is the contract this document describes; bodies are not
implemented yet.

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
| `packages/app` | application | Use cases (`Learning`, `Execution`, `Auth`), the ports they need, `Authorized<C>`. No SQL, HTTP, React or TanStack. |
| `packages/infra` | infrastructure | SQLite adapters and migrations, the artifact store, the compile-service client, rate-limit tables, the catalog loader, validated configuration. |
| `packages/compiler-protocol` | contract | The app-to-sandbox HttpApi: compile and health. |
| `packages/runner` | runtime | The runtime port (`ExecutionRuntime`, `ServerGateway`, `TechnologyClient`), the `WasiExecutor` with a browser (Web Worker) and a Node (worker_threads) implementation, and the compile-on-server strategy. |
| `packages/tech-rust` | technology | The Rust `Technology` value (fences, check files, build planning, grading) and its browser facet (`./client`: CodeMirror mode, runtime). |
| `packages/content` | build time | The content compiler, lock rules, NOTICE generation, the content CLI. |
| `apps/web` | transport and UI | TanStack Start: routes, server functions and the Effect bridge, step renderers, the composition root (`src/server/runtime.ts`). |
| `apps/compiler` | sandbox service | The compile service that runs in the VM: HttpApi server, jail, toolchain profiles. |

Dependencies point one way:

```
brand <- domain <- { app, runner, tech-rust, content, compiler-protocol }
runner <- tech-rust (browser facet) <- apps/web (lazy, browser only)
app <- infra <- apps/web/src/server/runtime.ts   (the only importer of infra)
compiler-protocol <- { infra, apps/compiler }
```

The package scope is neutral (`@workspace/*`) and environment variables carry no product
name, so renaming the product touches `packages/brand`, the repository and the image names.
A layer test (phase 1 of the plan) reads every `package.json` and import and fails CI when an
edge outside this graph appears.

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
| `step` | the compiled step as stored in the course bundle |
| `view`, `toView` | what the browser may see; drops answer keys, solutions and hidden check code |
| `evidence` | what the browser may assert |
| `state`, `initial` | what is remembered per learner and step, as JSON |
| `feedback` | what the learner is told after evidence |
| `apply` | folds one piece of evidence into state; must be idempotent and order-independent |
| `status` | the completion rule, pure, against the current content |
| `fingerprint` | digest of the completion-relevant content |
| `verify` | kind-specific checks for `content verify` |

The registry (`steps/registry.ts`) is the only list of kinds. `Step`, `StepView`,
`EvidenceOf<K>`, the bundle schema and the view schema all derive from it. Generic layers
(bundle loading, the evidence server function, SQLite, roll-ups) see only `StepBehavior`:
JSON in, JSON out, decoding inside. The UI renderer map is
`{ readonly [K in StepKindTag]: StepRenderer<K> }`, so a kind without a renderer does not
compile.

Completion rules in v1:

| Kind | Evidence | Completed when | Verified by |
| --- | --- | --- | --- |
| Explainer | `Continue` | the learner continued | nobody; there is nothing to verify |
| Exercise | `ChecksRun{ticket, results}`, `RevealHint{index}`, `RevealSolution` | one check run passed every current check, citing a ticket for this learner, step and fingerprint | self-attested |
| Quiz | `Answer{questionId, selected}` | every current question answered correctly | the server |

Revealing a solution is allowed and recorded. It does not complete the exercise; passing
afterwards completes it as an assisted completion. That keeps one completion rule, and since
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
| `harness.planRun`, `planCheck` | server | build units; the check build appends one `mod` line to `main.rs` and generates the check module |
| `harness.grade` | browser, content CLI | exit 0 and "running 1 test"; a trap is a panic |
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
Interrupting the Effect terminates the worker.

The Rust implementation is `serverCompiledWasi`: `ServerGateway.compileRun` or `prepareCheck`
(server functions), then `loadArtifact` (`GET /api/artifacts/<id>`), then a `WasiExecutor`.
The browser executor is one dedicated module Worker running `@bjorn3/browser_wasi_shim`:
argv, empty environment, pre-supplied stdin, no preopened directories, stdout and stderr
capped at 64 KiB each, clocks and randomness from the browser. The wall clock is enforced
from the page by `worker.terminate()`; the next exec starts a new worker. Memory is capped at
link time. The Node executor runs the same worker code under worker_threads for
`content verify`, so authors' solutions are graded by the code learners run.

## Run and Check

Run (an explainer code block or an exercise):

```
editor files -> runtime.run -> compileRun (server function, POST, CSRF header)
  bridge: decode -> Auth.authorize(cookie, "compile")
  Execution.compileRun:
    technology has a compile profile, else "unsupported"
    -> SourcePolicy, else "source-policy"
    -> key = digest(canonical build unit) -> artifact store hit? return it (no queue, no charge)
    -> per-user token bucket on misses (burst 6, then 1 per 5 s), else "rate-limited"
    -> in-flight map by key: identical concurrent requests share one compile
    -> semaphore (COMPILE_CONCURRENCY) with at most COMPILE_QUEUE waiters, else "busy"
    -> Compiler.compile (HTTPS to the VM, COMPILE_TIMEOUT_MS) -> artifact store put
    -> compile_jobs row (hit or miss)
  <- Compiled{artifactId, warnings} | CompileFailed{diagnostics}
browser: GET /api/artifacts/<id> (owner checked, private immutable cache)
  -> worker exec(argv ["main.wasm"], 5 s) -> RunReport
```

Check (an exercise):

```
runtime.check -> prepareCheck({courseId, stepId, files})
  bridge: decode -> Auth.authorize(cookie, "compile")
  Execution.prepareCheck:
    locate the step in the catalog (checks come from content, never from the client)
    -> harness.planCheck: unit 0 = test build; unit 1 = program build if an output check exists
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
- v1 has no grades, scores, certificates, leaderboards or cohort views. Admin views label
  exercise completions as self-reported.

## Sandbox threat model

Assets: the compile VM, the app host and its data, other learners' code and artifacts, the
Proxmox host, the internal network. Attacker: any invited learner, or anyone holding a stolen
session, submitting arbitrary source.

| Threat | Example | Controls |
| --- | --- | --- |
| Compile-time file read | `include_str!("/etc/passwd")`, `#[path = "/x"] mod m;` | the jail root is an empty tmpfs; only `/job` and the read-only toolchain are mounted; nothing secret in either; `--remap-path-prefix` hides paths in diagnostics |
| Compile-time environment read | `env!("COMPILER_TOKEN")` | environment cleared inside the jail; the bearer token never enters it |
| Compile-time code execution | build scripts, procedural macros, `-C linker` | plain `rustc`; argv fixed per profile, never from the request; no `-L` or `--extern`; the sysroot has std only; stable toolchain, `RUSTC_BOOTSTRAP` unset, `#![feature]` fails |
| rustc or LLVM memory-safety bug | crafted source | namespaces, uid 65534, no capabilities, seccomp allowlist; then the VM kernel; then no egress |
| Resource exhaustion | macro or type recursion, huge `static` arrays, slow linking | cgroup `memory.max` 768 MiB, `pids.max` 32, `RLIMIT_CPU` 10 s, wall 15 s, `RLIMIT_FSIZE` 16 MiB, tmpfs 64 MiB, diagnostics capped at 256 KiB; the result `LimitExceeded` is cached |
| Path tricks | `../x.rs`, absolute paths, symlinks | `FilePath` schema in the app; checked again in the sandbox; files written with `O_EXCL` in a fresh directory |
| Queue flooding | many large distinct compiles | sign-in required; per-user token bucket on misses; single flight per key; global semaphore with bounded waiters; source caps (12 files, 64 KiB) before queueing; request body cap |
| Lateral movement | an escaped jail | Proxmox firewall: inbound only from the app host on the compiler port, outbound denied (DNS included); the VM holds no user data and no credentials except the token it verifies |
| Learner code against the page | wasm reading cookies or the DOM | wasm runs only in a worker with no DOM; the worker CSP has no `connect-src`; the WASI shim exposes no files or network; the page CSP has no `wasm-unsafe-eval` |
| Learner code against other learners | a crafted artifact id | artifacts are content-addressed and served only to users whose own requests produced them (`compile_jobs`) |

Isolation tool: nsjail per job ([ADR 0002](adr/0002-nsjail-per-job-inside-a-dedicated-vm.md)).
Per job: `mkdtemp` on tmpfs, write files, `nsjail --config rustc.cfg -- rustc <profile argv>`,
read `out/main.wasm` (capped), parse JSON diagnostics (capped), remove the directory in a
finalizer that also runs on interruption. Nothing persists between jobs.

Toolchain profile `rust-wasip1-v1` (the compiler image pins the exact stable toolchain):
`rustc --edition 2024 --target wasm32-wasip1 --crate-type bin -C opt-level=1 -C panic=abort
-C overflow-checks=on -C debug-assertions=on -C strip=symbols`, link arguments capping memory
at 64 MiB and the stack at 1 MiB, JSON diagnostics, plus `--test` for test builds. No
`--cap-lints`: deny-by-default lints must stay errors because lessons rely on them.

### Dev sandbox and the gap to production

The dev host is an LXC container with Docker and no Rust toolchain. `deploy/dev/compose.yaml`
(phase 3) runs the same compiler image with `JAIL=dev`: rustc runs directly in a container
with no network, a read-only root, all capabilities dropped, `no-new-privileges`, pids and
memory limits, and a tmpfs `/job`, behind the same HTTP protocol. The app code path is
identical.

Missing in dev: per-job namespaces and the seccomp allowlist (jobs share one container), a
kernel of its own (the LXC host kernel is shared), and the VM boundary. Acceptable because
only the developer submits code there. The compiler reports `jail: "dev"` from `/v1/health`
and the app refuses to start in production against it. CI runs the escape suite against the
real nsjail configuration on a GitHub runner, so production isolation is tested, not assumed.

## Web app security

- CSP on pages: `default-src 'self'; script-src 'self' 'nonce-…'; style-src 'self' 'nonce-…';
  img-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none';
  frame-ancestors 'none'; form-action 'self' <OIDC issuer>`. No `unsafe-eval`, no
  `wasm-unsafe-eval`. The nonce is per request and passed to Start's hydration script.
- The worker script has its own CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'`.
- Also: `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, an empty `Permissions-Policy`, HSTS in production.
- Content renders from the Doc tree. There is no `dangerouslySetInnerHTML`; raw HTML in
  Markdown fails the build; SVG diagrams are sanitized at build time and served as images.
- CSRF: every non-GET needs `Sec-Fetch-Site: same-origin` (or, when absent, `Origin` equal to
  `PUBLIC_ORIGIN`) and the custom header from `packages/brand`. The client adds the header to
  every server-function call.
- Logging: method, route id, status, duration and request id. Never raw URLs, query strings,
  cookies, bodies, tokens or codes. Secrets are `Redacted` in types, so a stray log prints
  `<redacted>`.

## Accounts and auth

Adapted from redrop ([ADR 0007](adr/0007-auth-adapted-from-redrop.md)).

- Accounts are invite-only, with roles `admin` and `user`. First start with no admin logs a
  one-time setup URL. Admins create invite links (with a role) and password reset links. One-time
  links are stored hashed, expire (invite 7 days, reset 1 hour, setup 24 hours), are consumed
  by one `UPDATE … RETURNING`, and carry the token in the URL fragment so it never reaches
  server logs, proxies or `Referer`; the page posts it.
- Password sign-in: argon2id; a name that fails the username rule is refused before any
  limiter or query; per-network limit (IPv6 grouped by /64); per-account backoff (5 free
  failures, then 1 s doubling to 15 min, applied to unknown names too and charged before the
  hash check); a dummy hash verify for unknown names; TOTP when enabled (5 wrong codes per
  account per hour; a code is accepted once, by compare-and-set on the last accepted step).
- OIDC: authorization code with PKCE, state and nonce kept in a sealed `__Host-` cookie for
  10 minutes; the ID token verified against the issuer's keys. Identities are keyed by
  (issuer, subject) and linked only from the account page or by accepting an invite through
  OIDC. Never by email.
- Sessions: 32 random bytes in a `__Host-` cookie (Secure, HttpOnly, SameSite=Lax), stored as
  SHA-256, 30 days, with the sign-in method. Linking keeps the method, so only a real SSO
  sign-in yields an SSO session. With `ADMIN_REQUIRE_SSO` (default true, forced in
  production), admin capability needs an SSO session, and admins link or unlink identities
  only from one.
- A password change ends the account's other sessions; a reset ends all of them; disabling a
  user ends all of them. Each is one transaction with the change.
- Recheck: `Auth.authorize(token, capability)` runs on every server-function call after the
  body is decoded. It is a short read and never holds a write transaction, so a slow compile
  never holds SQLite's write lock.
- Rate-limit tables are bounded LRU maps in one process; keys over 64 bytes are stored as
  their SHA-256. Client addresses come from `TRUSTED_PROXIES` and `TRUSTED_PROXY_HOPS`; the
  socket address otherwise.

## Persistence

SQLite under `DATA_DIR`, WAL, `foreign_keys=ON`, `STRICT` tables, epoch-millisecond times.
Migrations are numbered Effect programs run at boot in a transaction; they are additive
within a release. Full DDL: `packages/infra/src/migrations/0001_init.ts`.

| Table | Key | Holds |
| --- | --- | --- |
| `users` | id | username (unique, case-insensitive), display name, argon2id hash or null, sealed TOTP secret, TOTP enabled and last step, role, disabled |
| `identities` | (provider, subject) | linked OIDC identities |
| `sessions` | token hash | user, method (`password` or `oidc`), created, expires |
| `one_time_links` | token hash | purpose (`invite`, `reset`, `setup`), target user or role, creator, expiry, used |
| `step_progress` | (user, course, step) | kind, kind-owned state JSON (16 KiB cap), first completed at, updated at |
| `drafts` | (user, course, step) | the learner's files (256 KiB cap) |
| `check_tickets` | id | user, course, step, fingerprint, issued at; pruned after 24 h on insert |
| `check_attempts` | id | passed and total per check run; last 20 per learner and step |
| `compile_jobs` | id | user, cache key, artifact, purpose, step, outcome, cached, duration; no source; pruned after 90 days |
| `audit_events` | id | auth and admin events: action, actor, subject, network prefix, detail without secrets |

Content is not in the database, so there are no foreign keys from progress to content.
Roll-ups iterate the course index, never the rows, so orphaned rows cannot inflate totals.
The artifact cache is a byte-bounded LRU on disk under `DATA_DIR/artifacts`; it is
disposable and not backed up.

## Configuration

Validated at boot by `packages/infra/src/config.ts`; a missing required value fails startup
with its name. Production refuses insecure combinations instead of warning.

| Variable | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `production` | `production` or `development` |
| `PUBLIC_ORIGIN` | required | `https://` in production |
| `DATA_DIR` | `/data` | SQLite and artifact cache |
| `CATALOG_DIR` | `/app/catalog` | course bundles, baked into the image |
| `SECRET_KEY` | required | 32 bytes, base64; seals TOTP secrets and the OIDC state cookie |
| `ADMIN_REQUIRE_SSO` | `true` | must be true in production |
| `PASSWORD_LOGIN` | `true` | |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_LABEL` | unset | all or none; required in production |
| `TRUSTED_PROXIES`, `TRUSTED_PROXY_HOPS` | empty, 1 | |
| `COMPILER_URL`, `COMPILER_TOKEN`, `COMPILER_CA_FILE` | required | `https://` and a CA file in production |
| `COMPILE_CONCURRENCY`, `COMPILE_QUEUE`, `COMPILE_TIMEOUT_MS` | 2, 16, 20000 | |
| `ARTIFACT_CACHE_BYTES` | 1 GiB | |

## Testing

| Level | What | How |
| --- | --- | --- |
| Domain | kind laws (apply idempotent and order-independent), the status table, Outdated, fingerprint stability (prose edits leave it unchanged; golden digests), registry exhaustiveness, `Principal.canAdmin` matrix | vitest and `@effect/vitest`, Schema-derived arbitraries |
| Technology | fence parsing on every info string upstream uses; check planning golden output; grading table | unit |
| Content | compiler error paths on fixture courses; lock rules; on the real courses `validate`, `check-lock`, `notice --check`, `verify` | CI with the compiler image |
| Application | services on in-memory SQLite with a fake compiler and TestClock: admission (rate limit, single flight, busy, cache hit skips the queue), ticket scoping across users, evidence rejection, two concurrent evidence writes equal the sequential result, authorization matrix (role, method, admin-requires-SSO), session ending on password change, TOTP replay, link single use and expiry, OIDC against a fake issuer (no email linking), backoff | `@effect/vitest` |
| Web | bridge: decoding before authorization, typed errors encoded, defects opaque, every contract has a capability; CSRF (missing header, cross site); CSP snapshot; technology registries list the same ids | vitest |
| Runner | browser executor in real Chromium: a trap fails one check only, a timeout replaces the worker, output and memory caps; Node executor on committed fixture `.wasm` files built by a CI Rust job | vitest browser mode |
| Sandbox | escape suite against the nsjail and dev jails: file reads, environment, macro bombs, huge statics, many files, path tricks, network probes; each must fail closed | privileged CI job |
| End to end | invite, sign up, lesson, run, failing check, fix, pass, course tally; quiz with retry; reveal; content edit making a step Outdated; a CSP violation fails the test | Playwright against the dev compose stack |
| Shutdown | SIGTERM during a compile: interrupted, job directory removed, exit within the grace period | integration |

CI also runs formatting, lint, `tsc`, the layer test, dependency audit, image builds and an
image vulnerability scan.

## Deployment

- App host, Docker Compose: `app` (distroless Node 24 pinned by digest, uid 10001, read-only
  root, tmpfs `/tmp`, volume `/data`, all capabilities dropped, `no-new-privileges`, health
  check `/healthz`, `stop_grace_period: 30s`) behind the existing reverse proxy. Course
  bundles are baked into the image.
- Compile VM on Proxmox (own kernel; 4 vCPU and 4 GiB to start): Docker Compose `compiler`
  (multi-stage image with the pinned Rust toolchain, the `wasm32-wasip1` target and nsjail
  from a pinned commit; nothing else at runtime). Proxmox firewall: inbound from the app host
  only, outbound denied. TLS with a private CA the app pins; bearer token from a compose
  secret.
- Images are built, scanned and pushed to private GHCR only by GitHub Actions, after every
  check passes, tagged with the version and the commit SHA. Compose files reference digests.
- Backups: nightly `VACUUM INTO` of SQLite by a one-shot compose service, plus volume
  snapshots. Upgrade order: compiler first (profiles are additive), then app. Rollback: the
  previous digest; migrations within a release are additive, so the previous app runs on the
  new schema.
- Observability: JSON logs through Effect's logger; metrics for compile queue depth, wait,
  duration, cache hit rate, refusals by reason and evidence rejections by reason.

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

## Tradeoffs accepted

- We accept self-attested exercise completion in exchange for never running learner code on
  a server; v1 ships no grades, certificates or leaderboards.
- We accept a JSON state column with kind-owned schemas in exchange for no migration per new
  kind; kinds must keep state backward-decodable.
- We accept Outdated counting as done in exchange for never taking earned progress away over
  an edit the learner did not cause.
- We accept two runtimes meeting at one bridge in exchange for not owning SSR, hydration and
  routing.
- We accept one erasure cast per registry-derived schema in exchange for fully typed kinds
  everywhere else.
- We accept in-memory rate limits and in-flight maps (one app instance) in exchange for no
  extra infrastructure on an invite-only platform.
- We accept a release per content change in exchange for reviewed, verified content and a
  runtime with no content parser.
- We accept an extra compile for exercises with output checks (usually a cache hit from the
  learner's last Run) in exchange for checks that read like the program's real output.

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

- Is "self-reported exercise progress, no certificates" acceptable for v1, and should a future
  verified mode be allowed to revisit ADR 0001?
- Should Outdated count as done in course totals, or be shown separately?
- Should revealing a solution be gated (after a number of failed check runs, or after all
  hints), or always available as designed?
- Are drafts stored on the server in scope for v1? They are cheap but store learner code
  server-side; the alternative is browser storage only.
- Can nsjail run without `CAP_SYS_ADMIN` in the compiler container on the chosen VM image? The
  CI escape suite decides; ADR 0002 records the result.
- Is argon2id available through Node's crypto on the pinned Node 24 for `effect`'s KDF API, or
  does infra need a native binding?
- Do libtest's `--exact` filtering and `--test-threads 1` behave as assumed on
  `wasm32-wasip1` with the pinned toolchain? Does the link-time stack size make deep
  recursion trap cleanly? Both are verified by the first runner tests in phase 3.
- Recursive exercises cannot reach some inputs within the time limits (the Fibonacci overflow
  needs `fib(48)`). Such questions go into quizzes; are 2 s per check and 20 s per compile the
  right budgets?
- What is the effect of TanStack Start's release cadence on maintenance? The bridge confines it;
  the dependency update workflow (phase 1) makes it visible.
- The product name may change. It lives in `packages/brand`, the repository and image names.

## Next implementation step

Phase 1 of [PLAN.md](PLAN.md): implement `packages/domain` for real (ids, Doc, digests, the
three kinds, `behaviorOf`, `applyEvidence`, `stepStatus`) with the kind-law property tests,
plus formatting, lint, the layer test and CI.
