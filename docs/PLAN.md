# Implementation plan

Each phase ends with merged pull requests whose checks pass and whose result can be shown.
The typed sketch in `packages/` and `apps/` is the contract; a phase that needs to change a
signature says so in its pull request instead of working around it. Open work is in the issues:
phase 8 is [#16](https://github.com/mrRedSun/umilka/issues/16), phase 9 is
[#23](https://github.com/mrRedSun/umilka/issues/23), and the interface overhaul is
[#14](https://github.com/mrRedSun/umilka/issues/14).

## Phases

0. **Proof of compile and run (done).** The design holds, with changes. Compiling and running
   feels interactive, one fresh instance per check works, and the content security policy
   holds. It changed the `rustc` command, output streaming, the bound on stopped workers, how
   checks report locations, and what we say about the dev jail. Results:
   [what the proof found](DESIGN.md#what-the-proof-found). nsjail could not be tested there; see
   phase 8.
1. **Foundations and the domain (done).** CI: format, lint, `tsc`, tests, the layer test, a
   dependency audit, and a dependency licence check (an allowlist of permissive licences;
   anything unknown or copyleft fails and needs a person's decision), all actions pinned to
   SHAs, with timeouts and concurrency groups, plus the dependency update workflow. Implement
   `packages/domain`: ids, Doc, `contentDigest`, the three step kinds with
   `exerciseFingerprint`, `behaviorOf`, `applyEvidence`, `stepStatus`, tallies. Tests: kind laws
   as properties, the status table, fingerprint golden values, registry exhaustiveness.
   Shippable: a tested domain library. Left for later phases, typed and failing if called: the
   kinds' `authoring` decoders (phase 2) and `verify` (phase 3), both done since.
2. **Content compiler and CLI (done).** `packages/content` (Markdown and directives to Doc, the step
   normalizer, the Rust fence and check parsers, practice rules, licence rules, lock rules,
   NOTICE generation) and the `validate`, `lock`, `check-lock`, `notice`, `upstream` and
   `build` commands. Generate the first `course.lock.json` and NOTICE for the sample lessons.
   Tests: fixture courses for every error and warning. Shippable: CI validates `courses/`,
   including attribution against the pinned upstream commit.
3. **Compiler service and runner (done).** `apps/compiler` with the dev jail and the
   `rust-wasip1-v1` profile as the proof left it, its multi-stage image, the dev compose file;
   `packages/runner` with the Node executor; `content verify`. Tests: runner fixtures, the escape
   suite against the dev jail, `verify` on the sample lessons. Shippable: CI proves every
   solution passes, every starter fails, and every quiz answer agrees with rustc.
4. **The lesson page, with the development learner (done).** Migrations for the learning tables,
   `DevLearnerAuthLive` behind `AUTH_MODE=dev-learner`, the catalog loader, `Learning` and
   `Execution`, the bridge with CSRF and security headers, the lesson page with the three
   renderers, the CodeMirror editor in standard mode, the browser executor and worker,
   artifacts with ownership, drafts with the crash buffer, the course overview and resume, the
   attribution footer, the course page, the credits page and the licence routes. Tests:
   services with a fake compiler; Playwright end to end on the sample lessons. Shippable: the
   two sample lessons work end to end in dev.
5. **Vim mode (done).** The lazy Vim chunk, the toggle and its stored setting, the mode line,
   Neovim-style defaults, undo in Vim's steps, folds, `:w`, clipboard on yank, the unload guard,
   focus escape. Tests: the key tables in real Chromium (docs/DESIGN.md) and an exercise solved by
   keyboard alone. Shippable: Vim mode on every editor. The logo came with it.
6. **Accounts (done).** `AuthLive` beside `DevLearnerAuthLive` (one Layer; no service changes),
   `AccountsLive`: setup link, invites, password and TOTP sign-in, sessions, reset links, rate
   limits, the account pages, the settings page with Vim mode in it, and `pnpm accounts` for the
   server's owner until there are admin pages. Tests: the auth matrix, TOTP replay, link races,
   backoff, session ending, and boot tests that production refuses `AUTH_MODE=dev-learner`. Shippable: an invite-only app in dev.
7. **OIDC and admin (done).** OIDC sign-in, linking and invite acceptance; admin pages for invites,
   users and the audit log; the admin-requires-SSO rule. Tests: a fake issuer with every way to be
   wrong, the auth matrix with single sign-on sessions and admins, races over the last admin, and boot
   tests of production configurations. A real provider is
   [#22](https://github.com/mrRedSun/umilka/issues/22). Shippable: the production auth model, complete.
8. **Production deployment ([#16](https://github.com/mrRedSun/umilka/issues/16)).** The nsjail jail with its seccomp policy and the escape suite against it in CI are done
   ([#17](https://github.com/mrRedSun/umilka/issues/17)). So is the app's side: its image, compose file, backups, restore, upgrade and rollback
   ([#19](https://github.com/mrRedSun/umilka/issues/19)). CI publishes the images to private GHCR with version and SHA tags, scanned, with the notices of everything
   in them on the credits page ([#20](https://github.com/mrRedSun/umilka/issues/20), [RELEASES.md](RELEASES.md)).
   The service's own https and its secrets as files are done ([#69](https://github.com/mrRedSun/umilka/issues/69)), and so is the compile VM's document
   ([#70](https://github.com/mrRedSun/umilka/issues/70), [COMPILE-MACHINE.md](COMPILE-MACHINE.md)). Every item in "To test on a real VM" below has a
   recorded result. Release 0.2.0 was the first one on a real server.
9. **The Rust course ([#23](https://github.com/mrRedSun/umilka/issues/23)).** Lessons below, one module per pull request, each passing `verify`,
   `upstream` and the practice rules with `--deny-warnings`. Can start once phase 4 works and
   run alongside phases 5 to 8.

### To test on a real VM (phase 8)

CI answers items 1 to 11 for Ubuntu 24.04 (`pnpm check:nsjail`); each has its result below. On
2026-12-24 a real VM was checked too, with release 0.2.0
([#18](https://github.com/mrRedSun/umilka/issues/18), results in [COMPILE-MACHINE.md](COMPILE-MACHINE.md#what-was-tried)):
items 1, 2, 4, 5, 8, 12 and 13. The others need the test's own containers.

1. nsjail starts a job without `CAP_SYS_ADMIN` on the chosen VM image, with rootless cgroup v2
   delegation. **CI: yes**, ADR 0002 says how. On the VM: the container becomes healthy.
2. Every file-read probe the dev jail failed (`/etc/passwd`, `/proc/1/environ`,
   `/proc/self/environ`, `../` paths, `#[path]` targets, reads through a const panic) fails with
   "not found", from an empty tmpfs root with `/proc` disabled. **CI: passes** (`escape-files`).
3. With two jobs running, neither sees the other's PID, `/proc` entries or `/job` directory.
   **CI: passes** (`escape-files`, `nsjail`).
4. The jail's environment is empty except for `TMPDIR`: every other `option_env!` is `None`,
   and the bearer token never reaches it. **CI: passes** (`escape-files`, `nsjail`).
5. Each limit is enforced and reported as `LimitExceeded` with the right kind: memory 256 MiB,
   CPU 10 s, wall 15 s, file size 4 MiB, tmpfs 64 MiB, diagnostics 256 KiB. **CI: passes**
   (`escape-bombs`, `nsjail`).
6. `pids.max` 32 per job is enough for rustc and LLVM on every lesson program and test build,
   with no spurious thread failures. **Measured: 8 at most**, nsjail's own two included, over the 38
   compiles of `content verify` with 2 lessons.
7. The seccomp allowlist lets rustc and rust-lld finish every lesson build, and a disallowed
   syscall kills the job. This needs a helper binary: learner source cannot make syscalls at
   compile time. **CI: passes** (`content`, `nsjail`).
8. No network inside the jail, loopback included, and the VM's egress is denied, DNS
   included, checked from the VM and from inside a jail. **CI: passes for the jail and its
   container.** **On the VM: no way out**, `compile-machine.sh check`.
9. Only `/dev/null` exists: `include_bytes!("/dev/zero")` fails with "not found" instead of eating
   memory. **CI: passes** (`escape-files`). The compiler does not need `/dev/urandom` either.
10. The job directory is gone after a success, a failure, a limit kill and a service SIGTERM,
    and the tmpfs is empty between jobs. **CI: passes** (`escape-bombs`, `nsjail`, `shutdown`), the
    job's cgroup included.
11. nsjail's startup cost per job, on top of the measured rustc times. **Measured**, in ADR 0002.
    `pnpm jail:cost` repeats it on the VM.
12. The Proxmox firewall: inbound only from the app host, on the compiler port and ssh, outbound denied.
    **On the VM: yes.**
13. `/v1/health` reports the jail kind, and the app refuses `dev` in production. **Both:** the first
    on the VM, the second in CI (`check:deploy`).

Also unmeasured: Firefox, Safari and mobile browsers (worker termination, worker CSP, trap
texts, stack depth, clipboard), a first compile after the VM boots, and many learners compiling
at once. Phase 4 covers the browsers it claims to support; phase 8 covers the rest.

## Rust fundamentals: lesson map

Adapted from Comprehensive Rust Days 1 to 4 at commit
`1d2c86af6591a2bc57aaabae8c193b686519344d`. 8 modules, 45 lessons, about 17.5 hours
(1,054 minutes). Out of scope: the Unsafe Rust chapter (Day 4 afternoon, including the FFI
Wrapper exercise, whose libc directory APIs do not exist on `wasm32-wasip1`), Macros,
Android, Chromium, Bare Metal, Concurrency, and the Idiomatic and Unsafe deep dives. Using std
macros (`println!`, `vec!`, `assert_eq!`, `todo!`) is in scope.

Steps: E explainer, X small exercise, G the guide's exercise (always adapted), Q quiz. In the
Practice column, "(A)" marks a small exercise that is adapted: it reuses code or a distinctive
example from the page named with it, or from the lesson's own page on that topic when none is
named. The others are original, which binds the author: an exercise without "(A)" uses its own
program, not the page's. The rule is in COURSE-FORMAT.md, "Adapted or original"; every X below
was checked against the upstream pages at the pinned commit. When a lesson is written, check
again: if the finished exercise ends up closer to upstream than planned here, it is adapted.
Minutes use the planning estimates in docs/COURSE-FORMAT.md ("Small exercises") with each
guide exercise at its upstream estimate. Totals: 93 explainers, 92 small exercises, 22 guide
exercise steps (three exercises split into two parts), 26 quizzes; practice is about three
quarters of learner time.

Before a lesson is written, check the licence header of every upstream page it uses
(COURSE-FORMAT.md, "Before adapting a page").

### Module 1: Basics (Day 1 morning)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 1 | Hello, Rust | original, `hello-world/{what-is-rust,benefits}` | E X E X Q | 16 | Opens with "How code runs here" (original): compiled on a server, run in your browser, and the limits. X: change the greeting; fix a missing `!` on `println`. |
| 2 | Types and values (sample) | `types-and-values/{hello-world,variables,values}` | E X E X E Q | 18 | Built, see `courses/`. X: print two lines; fix an assignment to an immutable variable (A). |
| 3 | Arithmetic, inference and Fibonacci (sample) | `types-and-values/{arithmetic,inference,exercise,solution}` | E X E X G Q | 30 | Built. X: widen a type that overflows; give one variable one type (A). G: Fibonacci. Q: choose the fix for a `fib` that overflows. |
| 4 | Blocks, if and match | `control-flow-basics/{blocks-and-scopes,if,match}` | E X E X E X Q | 22 | X: predict and fix shadowing in a block; complete `abs` using `if` as an expression; turn the number-to-word `match` into a function (A). |
| 5 | Loops | `control-flow-basics/{loops,loops/for,loops/loop,break-continue,break-continue/labels}` | E X E X E X Q | 22 | X: sum `1..=n` with `for`; `loop` returning a value with `break`; labelled `break` out of a nested search (A). A tip has the learner run `loop {}` to see the 5 s limit on purpose: an example that never ends could not pass `content verify`. |
| 6 | Functions and the Collatz sequence | `control-flow-basics/{functions,macros,exercise,solution}` | E X E X G | 28 | X: write `square` from scratch; replace the `todo!()` in `fizzbuzz` and inspect with `dbg!` (stderr tab) (A, `macros`). G: Collatz. |

### Module 2: Compound types and references (Day 1 afternoon)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 7 | Arrays and tuples | `tuples-and-arrays/{arrays,tuples}` | E X E X Q | 16 | X: fix an out-of-bounds index by reading the panic message (A); return two values in a tuple. |
| 8 | Iteration, destructuring and transposing | `tuples-and-arrays/{iteration,destructuring,exercise,solution}` | E X E X G | 28 | X: sum an array with `for`; destructure a tuple in `let`. G: nested arrays (transpose), with a hidden non-symmetric input. |
| 9 | Shared and exclusive references | `references/{shared,exclusive}` | E X E X Q | 16 | X: fix an assignment through a shared reference (A, `shared`), the error the first explainer can explain; write `increment(&mut i32)`. Using a value while an exclusive borrow is alive is a quiz question. |
| 10 | Slices and strings | `references/{slices,strings}` | E X E X Q | 16 | X: slice the middle of an array (A); write `first_word(&str) -> &str` (A, `testing/unit-tests`). |
| 11 | Reference validity and geometry | `references/{dangling,exercise,solution}` | E X G Q | 30 | X: fix a dangling reference (A). G: geometry; checks compare `f64` with a tolerance. |
| 12 | Structs and enums | `user-defined-types/{named-structs,tuple-structs,enums}` | E X E X E X | 20 | X: add a field and print it (A); a newtype `Meters` (A, `methods-and-traits/traits/associated-types`); match on an enum. |
| 13 | Aliases, const, static and elevator events | `user-defined-types/{aliases,const,static,exercise,solution}` | E X E X G | 28 | X: replace a magic number with a `const`; fix a `static` misuse. G: elevator events; checks compare `Debug` output. |

### Module 3: Patterns, traits and generics (Day 2 morning)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 14 | Matching and destructuring | `pattern-matching/{infallible,match,destructuring-structs,destructuring-enums}` | E X E X E X Q | 22 | X: a match guard; destructure a struct parameter; destructure an enum with data. |
| 15 | Let control flow and expression evaluation | `pattern-matching/{let-control-flow,let-control-flow/if-let,let-control-flow/while-let,let-control-flow/let-else,exercise,solution}` | E X E X G | 28 | X: rewrite a `match` as `if let`; rewrite `hex_or_die_trying` with `let else` (A). G: expression evaluation; upstream `#[test]`s become checks; division by zero returns `Err`. |
| 16 | Methods and traits | `methods-and-traits/{methods,traits,traits/implementing,traits/supertraits,traits/associated-types}` | E X E X E X Q | 22 | X: add a method; implement a trait; use an associated type. |
| 17 | Deriving and the logger trait | `methods-and-traits/{deriving,exercise,solution}` | E X G Q | 24 | X: derive `Debug` and `PartialEq` so a check compiles. G: logger trait, captured through a `Vec<String>` logger. |
| 18 | Generic functions and data | `generics/{generic-functions,trait-bounds,generic-data,generic-traits}` | E X E X E X | 20 | X: make one generic function of two; add the missing bound (A); a generic range, `Bounds<T>`. |
| 19 | impl Trait, dyn Trait and generic min | `generics/{impl-trait,dyn-trait,exercise,solution}` | E X E X G Q | 26 | X: return `impl Iterator`; a `Vec<Box<dyn Shape>>`. G: generic `min`. `dyn` sizes use wasm32 numbers. |

### Module 4: Closures and the standard library (Day 2 afternoon)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 20 | Closures | `closures/{syntax,capturing,traits,exercise,solution}` | E X E X G Q | 26 | X: a closure for `sort_by_key`; fix a capture error (A). G: log filter. |
| 21 | Option, Result and String | `std-types/{std,docs,option,result,string}` | E X E X E X | 20 | X: return `Option` instead of a sentinel; match on a `Result`; build a `String`. The docs slide links to doc.rust-lang.org. |
| 22 | Vec, HashMap and the counter | `std-types/{vec,hashmap,exercise,solution}` | E X G Q | 30 | One explainer covers `Vec` and `HashMap`. X: count with `entry` (checks sort keys: iteration order is random) (A). G: counter. |
| 23 | Comparisons and operators | `std-traits/{comparisons,operators}` | E X E X Q | 16 | X: implement `PartialEq`; implement `Add` for a point (A). |
| 24 | From, Into, casting, Default and ROT13 part 1 | `std-traits/{from-and-into,casting,default,exercise}` | E X E X E G | 26 | X: `From<u8>`; fix a lossy cast (`usize` is 32 bits here). G part 1: rotate one byte (`rot13(u8) -> u8`). |
| 25 | Read, Write and ROT13 part 2 | `std-traits/{read-and-write,exercise,solution}` | E X G | 26 | `Read` and `Write` on `&[u8]` and `Vec<u8>`; no stdin. X: write lines into a `Vec<u8>` (A). G part 2: the `RotDecoder` reader. |

### Module 5: Memory management (Day 3 morning)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 26 | Program memory and ownership | `memory-management/{review,approaches,ownership}` | E Q E X E X | 18 | Stack and heap SVGs redrawn with wasm32 sizes, credited to the upstream diagrams. X: fix a use after move (A, `move`); return ownership from a function. |
| 27 | Move, Clone and Copy | `memory-management/{move,clone,copy-types}` | E X E X Q | 16 | X: clone to keep a value (A); derive `Copy` so a check compiles (A). |
| 28 | Drop and the builder type | `memory-management/{drop,exercise,solution}` | E X G Q | 30 | X: predict a drop order (output check) (A). G: builder type. |
| 29 | Box, Rc, trait objects and BST part 1 | `smart-pointers/{box,rc,trait-objects,exercise}` | E X E X E G | 26 | X: a recursive `enum List` with `Box` (A); share with `Rc`. G part 1: binary search tree `insert` and `len`. |
| 30 | Binary search tree part 2 | `smart-pointers/{exercise,solution}` | X G Q | 27 | X: a warm-up `contains` on a sorted `Vec`. G part 2: `has`, duplicates; a hidden check inserts 1,000 values. |

### Module 6: Borrowing and lifetimes (Day 3 afternoon)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 31 | Borrowing and the borrow checker | `borrowing/{shared,borrowck,examples}` | E X E X E X | 20 | Each X fixes one borrow error from the slides: a reference that outlives its value (A, `borrowck`); a shared and an exclusive borrow that overlap (A, `borrowck`); a `Vec` changed while borrowed (A, `examples`). |
| 32 | Interior mutability and the wizard's inventory | `borrowing/{interior-mutability,interior-mutability/cell,interior-mutability/refcell,exercise,solution}` | E X G Q | 30 | One explainer covers `Cell` and `RefCell`. X: fix a `RefCell` double borrow (panic message check) (A). G: wizard's inventory. |
| 33 | Borrowing and functions | `lifetimes/{simple-borrows,returning-borrows,multiple-borrows,borrow-both,borrow-one}` | E X E X E X Q | 22 | X: add the lifetimes `multiple` is missing (A, `multiple-borrows`); fix a returned borrow (A); choose which argument the result borrows (A, `borrow-one`). |
| 34 | Elision, struct lifetimes and protobuf part 1 | `lifetimes/{lifetime-elision,struct-lifetimes,exercise}` | E X E X G | 23 | X: remove annotations elision covers; a struct holding `&str` (A). G part 1: decode varints and tags. |
| 35 | Protobuf parsing part 2 | `lifetimes/{exercise,solution}` | E X G | 26 | X: split a byte slice by a length prefix (A, `exercise`). G part 2: fields into messages; the wire reader from part 1 is a `readonly` module. |

### Module 7: Iterators, modules and testing (Day 4 morning)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 36 | The Iterator trait | `iterators/{for,motivation,iterator,helpers}` | E X E X E X | 20 | X: implement `Iterator` for a countdown; replace a loop with `map` and `filter` (A, `helpers`); `take` and `skip`. |
| 37 | collect and IntoIterator | `iterators/{enumerate,collect,intoiterator,intoiterator-refs}` | E X E X Q | 16 | X: `collect` into a `HashMap`; iterate by reference (A, `intoiterator`). |
| 38 | Iterator method chaining | `iterators/{exercise,solution}` | X G | 34 | X: chain two adapters. G: method chaining. Over 30 minutes; see below. |
| 39 | Modules and visibility | `modules/{modules,filesystem,visibility}` | E X E X E X | 20 | Multi-file `group=` blocks. X: move a function into a module; fix a private-item error (A); split into `garden.rs` (A). Cargo layouts are static text. |
| 40 | Encapsulation, paths and the GUI library | `modules/{encapsulation,paths,exercise,solution}` | E X E X G | 28 | X: `use` and `super`; a private field with a constructor (A). G: GUI library, multi-file starter. |
| 41 | Unit tests and lints | `testing/{unit-tests,other,lints}` | E X E X Q | 16 | `mode: tests`. X: write two `#[test]`s for a function of our own; fix a warning shown with `warnunused`. Integration tests, doc tests and Clippy need Cargo: prose only. |
| 42 | The Luhn algorithm | `testing/{exercise,solution}` | X G | 34 | `mode: tests`. X: one test for a known card number (A, `exercise`). G: Luhn; checks grade the function on their own. Over 30 minutes; see below. |

### Module 8: Error handling (Day 4 afternoon)

| # | Lesson | Upstream (`src/`) | Steps | Min | Practice |
| --- | --- | --- | --- | --- | --- |
| 43 | Panics, Result and the try operator | `error-handling/{panics,result,try}` | E X E X E X Q | 22 | X: replace a panic with `Result`; handle an `Err` in `main`; use `?`. The `catch_unwind` slide becomes an explanation of abort. |
| 44 | Error conversions and error types | `error-handling/{try-conversions,compatibility,error,thiserror,anyhow}` | E X E X E X | 20 | X: `From` for `?` (A); a hand-written error enum with `Display` and `Error` (what `thiserror` generates) (A, `compatibility`); `Box<dyn Error + Send + Sync>` (what `anyhow` wraps). Both crates are named and linked, not used. |
| 45 | Rewriting with Result | `error-handling/{exercise,solution}` | E X G Q | 30 | X: turn one `unwrap` into `?`. G: rewriting with `Result`; hidden checks feed malformed input and expect `Err`, never a panic. |

### Known exceptions

- Lessons 38 and 42 run about 34 minutes: each is a single 30-minute guide exercise that
  has no natural split. Their `minutes` warning is accepted in review; if learners stall
  there, split the exercise into a guided first half.
- ROT13, the binary search tree and protobuf parsing are each split into two exercise steps
  across two lessons; part 2's starter is part 1's solution, provided.

Every Day 1 to 4 exercise except FFI Wrapper is included. Welcome and schedule pages are
dropped; lesson objectives replace them.
