# Every check runs in its own fresh WebAssembly instance

`wasm32-wasip1` aborts on panic, so a test harness running several checks in one instance stops at the first failing one and reports every check as failed. Each Rust check is compiled once into a libtest build (`rustc --test`) and then run in a fresh instance with `--exact <check>`; a check passes only when the instance exits 0 and libtest reports exactly one test run, so a mistyped filter cannot pass. Instantiating a compiled module again is cheap. A check that expects a panic can name the panic message, because under abort "any panic" would also accept a leftover `todo!()`.

## Considered options

- A WASI reactor (cdylib) exporting one function per check: no argv parsing, but it builds the learner's `main.rs` as a library, depends on reactor initialisation behaviour that is less proven on stable, and teaches nothing about `#[test]`.
- One instance running all checks: rejected by the panic=abort behaviour above.
