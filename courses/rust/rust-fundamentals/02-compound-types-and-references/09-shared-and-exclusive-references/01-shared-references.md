---
id: shared-references
kind: explainer
title: Shared references
---

A reference gives access to another value without taking ownership of it, which is also called
_borrowing_. Shared references are read-only: the value they refer to cannot change through them.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/shared.md).
#
fn main() {
    let a = 'A';
    let b = 'B';

    let mut r: &char = &a;
    dbg!(r);

    r = &b;
    dbg!(r);
}
```

A shared reference to a type `T` has type `&T`. The `&` operator makes a reference, and the `*`
operator _dereferences_ one, giving its value. Here `r` is mutable so that it can refer to
something else: `r = &b` points `r` at `b`, and changes neither `a` nor `b`. In C++, assigning
to a reference would change the value it refers to.

References are never null in Rust, so they need no null checks. They are implemented as
pointers, so they are small even when the value is large. The value still belongs to its
variable; a later module covers ownership, and how Rust makes sure a reference never outlives
its value.
