---
id: exclusive-references
kind: explainer
title: Exclusive references
---

Exclusive references, also called mutable references, allow changing the value they refer to.
The type of one to an `i32` is `&mut i32`.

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

With an exclusive reference as its parameter, a function can change a variable of its caller:

```rust,editable
# // Original to this course.
fn start_over(score: &mut i32) {
    *score = 0;
}

fn main() {
    let mut score = 70;
    start_over(&mut score);
    println!("score: {score}");
}
```

If the parameter were a plain `i32`, the function would get a copy of the number, and `score` in `main`
would stay 70. The same goes for an array of numbers.

Mind where `mut` goes. `let mut x_coord: &i32` is a shared reference that can be pointed at
something else, while `let x_coord: &mut i32` is an exclusive reference through which the value
can change.
