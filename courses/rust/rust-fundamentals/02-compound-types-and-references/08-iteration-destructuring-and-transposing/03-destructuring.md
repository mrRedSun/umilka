---
id: destructuring
kind: explainer
title: Patterns and destructuring
---

A pattern can take a larger value, such as a tuple, apart into its parts:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/destructuring.md).
#
fn check_order(seq: (i32, i32, i32)) -> bool {
    let (left, middle, right) = seq;
    left < middle && middle < right
}

fn main() {
    let seq = (1, 5, 3);
    println!(
        "{seq:?}: {}",
        if check_order(seq) { "ordered" } else { "unordered" }
    );
}
```

`let (left, middle, right) = seq;` gives each part of the tuple its own variable. The pattern is
_irrefutable_: the compiler can see that the value always has this shape. A plain variable name
is an irrefutable pattern too, which is why `let x = 5;` is a pattern as well.

Change the pattern to `(left, right)` and press **Run**: the compiler says the shapes do not
match. Patterns can also choose between values, which a later module covers.
