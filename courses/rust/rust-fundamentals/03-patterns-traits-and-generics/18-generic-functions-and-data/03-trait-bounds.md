---
id: trait-bounds
kind: explainer
title: Trait bounds
---

Generic code often needs to call methods of a trait on its values. A _trait bound_, `T: Trait`,
requires every `T` to implement that trait:

```rust,editable
# // Copyright 2022 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/trait-bounds.md).
#
fn duplicate<T: Clone>(a: T) -> (T, T) {
    (a.clone(), a.clone())
}

struct NotCloneable;

fn main() {
    let foo = String::from("foo");
    let pair = duplicate(foo);
    println!("{pair:?}");
}
```

Try passing a `NotCloneable` to `duplicate`: the compiler says it does not implement `Clone`.
When several traits are needed, join them with `+`, as in `T: Clone + PartialEq`.

You will also see bounds written in a `where` clause, which keeps long signatures readable:

```rust,ignore
# // Copyright 2022 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/trait-bounds.md).
#
fn duplicate<T>(a: T) -> (T, T)
where
    T: Clone,
{
    (a.clone(), a.clone())
}
```

Rust has no specialization: next to this `duplicate`, a separate `duplicate(a: u32)` for one type
is not allowed.
