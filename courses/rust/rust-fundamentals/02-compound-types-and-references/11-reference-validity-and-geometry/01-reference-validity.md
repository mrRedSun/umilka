---
id: reference-validity
kind: explainer
title: Reference validity
---

Rust enforces rules that keep references always safe to use. One is that a reference is never
`null`, so it needs no `null` check. Another is that a reference cannot _outlive_ the data it
points to:

```rust,editable,compile_fail=E0597
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/dangling.md).
#
fn main() {
    let x_ref = {
        let x = 10;
        &x
    };
    dbg!(x_ref);
}
```

`x` lives only until the end of its block, but `x_ref` would point at it after that. The
compiler refuses: `x` does not live long enough. A reference here is more than a pointer, because
the compiler checks how long the value behind it lives. The rest of these borrowing rules come
with ownership, in a later module.

Where other languages use `null` for "no value", Rust has the `Option` type, which can make any
type optional. It comes later, with enums and patterns.
