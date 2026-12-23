---
id: exclusive-references
kind: explainer
title: Exclusive references
---

Exclusive references, also called mutable references, allow changing the value they refer to.
They have type `&mut T`.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/exclusive.md).
#
fn main() {
    let mut point = (1, 2);
    let x_coord = &mut point.0;
    *x_coord = 20;
    println!("point: {point:?}");
}
```

"Exclusive" means that only this reference can be used to reach the value. While it is in use,
no other reference, shared or exclusive, can exist, and the value itself cannot be used. Try
printing `point` between the `let x_coord` line and the assignment, and read the error.

Mind where `mut` goes. `let mut x_coord: &i32` is a shared reference that can be pointed at
something else, while `let x_coord: &mut i32` is an exclusive reference through which the value
can change.
