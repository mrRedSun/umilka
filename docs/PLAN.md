# Implementation plan

Each phase ends with a merged pull request whose checks pass and whose result can be shown.
The typed sketch in `packages/` and `apps/` is the contract; a phase that needs to change a
signature says so in its pull request instead of working around it.

## Phases

1. **Foundations and the domain.** CI (format, lint, `tsc`, tests, dependency audit, the
   layer test, pinned action SHAs, timeouts, concurrency groups) and the dependency update
   workflow. Implement `packages/domain`: ids, Doc, `contentDigest` (pure SHA-256 over
   canonical JSON), the three step kinds, `behaviorOf`, `applyEvidence`, `stepStatus`,
   tallies. Tests: kind laws as properties, the status table, fingerprint golden values,
   registry exhaustiveness. Shippable: a tested domain library.
2. **Content compiler and CLI.** `packages/content` (Markdown and directives to Doc with
   mdast, the step normalizer, the Rust fence and check parsers in `tech-rust`, lock rules,
   NOTICE generation) and the `validate`, `lock`, `check-lock`, `notice` and `build`
   commands. Generate the first `course.lock.json` and NOTICE for the sample lesson. Tests:
   fixture courses for every error path. Shippable: CI validates `courses/`.
3. **Compiler service and runner.** `apps/compiler` with the dev jail and the
   `rust-wasip1-v1` profile, its multi-stage image, the dev compose file; `packages/runner`
   with the Node executor; `content verify`. Prove the open runner questions (libtest
   `--exact` on wasip1, stack overflow traps, memory cap). Tests: runner fixtures, the escape
   suite against the dev jail, `verify` on the sample lesson. Shippable: CI proves every
   solution passes and every starter fails.
4. **Persistence and accounts.** Migrations, the SQLite adapters, `Auth` with setup links,
   invites, password and TOTP sign-in, sessions, rate limits, the bridge with capabilities,
   CSRF and security headers, sign-in and account pages. Tests: the auth matrix, TOTP
   replay, link races, backoff, session ending. Shippable: an invite-only app where people
   can sign in.
5. **Learning flow.** `Learning` and `Execution` services, the catalog loader, the lesson page
   with the three renderers, CodeMirror, the browser executor and worker, artifacts with
   ownership, drafts, course overview and resume. Tests: application services with a fake
   compiler, Playwright end to end on the sample lesson. Shippable: the Types and Values
   lesson works end to end in dev.
6. **OIDC and admin.** OIDC sign-in, linking and invite acceptance against a fake issuer in
   tests and Authelia in dev; admin pages for invites, reset links and disabling users; the
   admin-requires-SSO rule. Shippable: production auth model complete.
7. **Production deployment.** The nsjail jail and its seccomp policy, the escape suite on a
   privileged CI runner, the compile VM runbook (Proxmox VM, firewall, private CA, compose),
   app compose with backups, health checks, upgrade and rollback docs, images published to
   private GHCR by CI with version and SHA tags. Shippable: a deployable release.
8. **The Rust course.** Lessons 1 to 22 below, a module per pull request, each passing
   `content verify`. Shippable: per module.

Phases 1 to 3 can overlap once the domain types settle; 4 and 5 depend on 1; 7 depends on 3.

## Rust fundamentals: lesson map

Adapted from Comprehensive Rust Days 1 to 4 at commit
`1d2c86af6591a2bc57aaabae8c193b686519344d`. 8 modules, 22 lessons, about 9 hours. Out of
scope: the Unsafe Rust chapter (Day 4 afternoon, including the FFI Wrapper exercise, whose
libc directory APIs do not exist on `wasm32-wasip1`), Macros, Android, Chromium, Bare Metal,
Concurrency, and the Idiomatic and Unsafe deep dives. Using std macros (`println!`, `vec!`,
`assert_eq!`, `todo!`) is in scope.

Steps: E explainer, X exercise, Q quiz.

### Module 1: Basics (Day 1 morning)

| # | Lesson | Upstream (`src/`) | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 1 | Hello, Rust | `welcome-day-1`, `hello-world/{what-is-rust,benefits,playground}` | E E E Q | The playground page becomes an original "How code runs here": compiled on a server, run in your browser, and the limits. |
| 2 | Types and values (sample, done) | `types-and-values/*` | E E E E E X Q | See the sample lesson. The panic question became a quiz: recursive `fib(48)` would only time out. |
| 3 | Control flow | `control-flow-basics/{blocks-and-scopes,if,match,loops,loops/for,loops/loop,break-continue,break-continue/labels}` | E E E E E Q | The infinite `loop` example shows the 5 s limit on purpose, in a callout. |
| 4 | Functions and the Collatz sequence | `control-flow-basics/{functions,macros,exercise,solution}` | E E X | "Macros" here is using `println!`, `dbg!` and `todo!`. `dbg!` writes to stderr, shown in its own output tab. |

### Module 2: Compound types and references (Day 1 afternoon)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 5 | Tuples and arrays | `tuples-and-arrays/*` | E E E E X | Nested arrays (transpose); a hidden check on a non-square input. |
| 6 | References | `references/*` | E E E E E X Q | The dangling-reference slide is a `compile_fail` block. Geometry checks compare `f64` with a tolerance. |
| 7 | User-defined types | `user-defined-types/*` | E E E E X | Enum size examples get wasm32 numbers. Elevator events checks compare `Debug` output. |

### Module 3: Patterns, traits and generics (Day 2 morning)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 8 | Pattern matching | `pattern-matching/*` | E E E E E X | Expression evaluation; upstream `#[test]`s become checks; division by zero must return `Err`. |
| 9 | Methods and traits | `methods-and-traits/*` | E E E E X Q | Logger trait checks capture output through a `Vec<String>` logger. |
| 10 | Generics | `generics/*` | E E E E E X | Generic `min`; a does-it-compile question on a missing `PartialOrd` bound. `dyn Trait` sizes use wasm32 numbers. |

### Module 4: Closures and the standard library (Day 2 afternoon)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 11 | Closures | `closures/*` | E E E X | Log filter. |
| 12 | Standard library types | `std-types/*` | E E E E E E X | The documentation slide links to doc.rust-lang.org. Counter checks sort keys before comparing: `HashMap` order is random. |
| 13 | Standard library traits | `std-traits/*` | E E E E E E X | `Read` and `Write` use `&[u8]` and `Vec<u8>`; a callout says there is no interactive stdin. ROT13 reads from a byte slice. |

### Module 5: Memory management (Day 3 morning)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 14 | Ownership and moves | `memory-management/{review,approaches,ownership,move,clone,copy-types}` | E E E E E Q | Stack and heap diagrams redrawn as SVG with wasm32 sizes (`String` is 12 bytes). |
| 15 | Drop and the builder pattern | `memory-management/{drop,exercise,solution}` | E X | Drop order checked with an output check. |
| 16 | Smart pointers | `smart-pointers/*` | E E E X | Binary search tree; `Rc` only. A hidden check inserts 1,000 values to catch accidental quadratic work. |

### Module 6: Borrowing and lifetimes (Day 3 afternoon)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 17 | Borrowing | `borrowing/*` | E E E E E X Q | Borrow errors are `compile_fail` blocks the learner fixes in place. The `RefCell` double borrow is `should_panic`. Wizard's inventory. |
| 18 | Lifetimes | `lifetimes/*` | E E E E E E X | Protobuf parsing, the longest exercise: the wire-format reader is a `readonly` module, with four hints. |

### Module 7: Iterators, modules and testing (Day 4 morning)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 19 | Iterators | `iterators/*` | E E E E E E X | Iterator method chaining. |
| 20 | Modules | `modules/*` | E E E E E X | The one multi-file lesson: `group=` code blocks and a multi-file starter. Cargo layouts become static text with a note on plain `rustc`. |
| 21 | Testing | `testing/*` | E E E X | `mode: tests`: Run lists the learner's `#[test]`s and runs each in its own instance; checks grade the Luhn function on their own. Integration tests, doc tests and Clippy need Cargo: prose only. `#[should_panic]` is explained, with a callout that panics abort here. |

### Module 8: Error handling (Day 4 afternoon)

| # | Lesson | Upstream | Steps | Adaptation |
| --- | --- | --- | --- | --- |
| 22 | Error handling | `error-handling/{panics,result,try,try-conversions,compatibility,error,thiserror,anyhow,exercise,solution}` | E E E E E E X Q | The `catch_unwind` example becomes an explanation of unwinding versus abort. `thiserror` becomes the hand-written `Display` and `Error` impls it generates; `anyhow` becomes `Box<dyn Error + Send + Sync>` with `?`; both name and link the crates. The exercise keeps the expression parser; hidden checks feed malformed input and expect `Err`, never a panic. |

Every Day 1 to 4 exercise except FFI Wrapper is included. Welcome and schedule pages are
dropped; lesson objectives replace them.
