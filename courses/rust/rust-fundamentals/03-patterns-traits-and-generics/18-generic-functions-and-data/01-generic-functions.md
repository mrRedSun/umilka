---
id: generic-functions
kind: explainer
title: Generic functions
---

Rust supports generics, which let you write an algorithm or a data structure once for many types.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/generic-functions.md).
#
fn pick<T>(cond: bool, left: T, right: T) -> T {
    if cond { left } else { right }
}

fn main() {
    println!("picked a number: {:?}", pick(true, 222, 333));
    println!("picked a string: {:?}", pick(false, 'L', 'R'));
}
```

`T` is a type parameter. Rust infers it from the arguments and the return value: `i32` in the
first call, `char` in the second. Any type works, your own structs included.

The compiler turns generic code into one plain version for each type it is used with, called
_monomorphization_. You get exactly the code you would have written by hand, so generics cost
nothing at run time.

This looks like a C++ template, but Rust checks a generic function once, for every `T` it
allows, before anyone calls it. Try returning `left + right` when `cond` is false: the compiler
refuses, because not every `T` can be added, even if only integers are ever passed in.
