# The server compiles learner code; only the browser executes it

Learner Rust is compiled to `wasm32-wasip1` by a sandboxed compile service and executed only in the learner's browser, in a Web Worker with a WASI shim. No server ever runs a learner program. We chose this over server-side execution because running untrusted programs is the larger attack surface and the larger cost, and over a fully in-browser Rust compiler because none is practical today. Execution sits behind a runtime port per technology, so an in-browser compiler (or Pyodide for Python) can later replace or skip the compile step without touching the core.

## Consequences

- Check results come from the learner's browser, so exercise completion is self-attested. Check tickets bind results to a real compile for that learner, exercise and fingerprint, which stops cheap forgery but not a learner editing their own browser. The owner has ruled out grades, certificates, leaderboards and cohort rankings; progress is a personal bookmark. Quizzes are graded on the server and are the one verified signal.
- Hidden checks are hidden from view, not secret: their code is inside the artifact the browser receives.
- A future "verified" mode would need server-side execution, which this decision rules out. Revisit this ADR before building one.
