---
id: impl-trait
kind: explainer
title: impl Trait
---

Like a trait bound, `impl Trait` can stand in the parameters and the return type of a function:

```rust,editable
# // Copyright 2022 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/impl-trait.md).
#
// Syntactic sugar for:
//   fn add_42_millions<T: Into<i32>>(x: T) -> i32 {
fn add_42_millions(x: impl Into<i32>) -> i32 {
    x.into() + 42_000_000
}

fn pair_of(x: u32) -> impl std::fmt::Debug {
    (x + 1, x - 1)
}

fn main() {
    let many = add_42_millions(42_i8);
    dbg!(many);
    let many_more = add_42_millions(10_000_000);
    dbg!(many_more);
    let debuggable = pair_of(27);
    dbg!(debuggable);
}
```

`Into<i32>` is the trait of the types that can be turned into an `i32`, and `x.into()` does it. The
comment above the function shows the longer way to write the same.

In a parameter, `impl Trait` is a generic parameter with a bound that has no name: the caller
chooses the type. In the return type, it means "one particular type that implements the trait,
which I will not name": the function chooses the type, and the caller knows only the trait. That
is handy for types whose names are long or cannot be written at all.

What is the type of `debuggable`? Write `let debuggable: () = pair_of(27);` and read the error.
It speaks of an _opaque type_: the compiler knows which type it is, but tells you no more than
`pair_of` promises, which is `impl Debug`.
