---
id: reference-validity
kind: explainer
title: Reference validity
---

Rust has rules that keep references always safe to use. One is that a reference always refers to a
value. Another is that it cannot _outlive_ that value, which means to be used after the value is gone:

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
compiler refuses: `x` does not live long enough. The rest of these borrowing rules come
with ownership, in a later module.

Where other languages use `null` for "no value", Rust has the `Option` type, which can make any
type optional. It comes later, with enums and patterns.
