---
id: generic-functions
kind: explainer
title: Generic functions
---

A _generic_ function is written once and works for many types:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/generics/generic-functions.md): `main` says "a character" in
# // place of "a string", since that is what it picks.
#
fn pick<T>(cond: bool, left: T, right: T) -> T {
    if cond { left } else { right }
}

fn main() {
    println!("picked a number: {:?}", pick(true, 222, 333));
    println!("picked a character: {:?}", pick(false, 'L', 'R'));
}
```

`T` is a type parameter. Rust infers it from the arguments and the return value: `i32` in the
first call, `char` in the second. Any type works, your own structs included.

The compiler turns generic code into one plain version for each type it is used with. You get exactly
the code you would have written by hand, so a generic function is as fast as one for a single type.

Rust checks a generic function once, for every `T` it allows, before anyone calls it. Try returning
`left + right` when `cond` is false: the compiler refuses, because not every `T` can be added, even if
only integers are ever passed in.
