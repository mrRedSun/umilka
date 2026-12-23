---
id: functions
kind: explainer
title: Functions
---

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/functions.md).
#
fn gcd(a: u32, b: u32) -> u32 {
    if b > 0 { gcd(b, a % b) } else { a }
}

fn main() {
    dbg!(gcd(143, 52));
}
```

Each parameter is followed by its type, the reverse of some languages, and `->` gives the return
type.

The last expression in a function body becomes its return value: leave out the `;` after it.
`return` is for returning early. The earlier lessons used `return` at the end too, which works,
but the bare value is the usual style. Try rewriting `gcd` with `return` to see the difference.

A function with no return type returns the unit type, `()`. `main` is one.

Rust has no overloading: each function has one implementation, with a fixed number of parameters
of fixed types, and no default arguments. Macros can take a varying number of arguments, and
parameter types can be generic, which a later module covers.
