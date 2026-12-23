---
id: slices
kind: explainer
title: Slices
---

A slice gives you a view into a larger collection:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/slices.md).
#
fn main() {
    let a: [i32; 6] = [10, 20, 30, 40, 50, 60];
    println!("a: {a:?}");

    let s: &[i32] = &a[2..4];
    println!("s: {s:?}");
}
```

A slice borrows from what it was sliced from: `&a[2..4]` borrows `a` with the starting and ending
index in brackets, and like any range, the end is not included. Leave out the start to begin at
0, and the end to go to the last element: `&a[..2]`, `&a[2..]`, and `&a[..]` for all of it.
`a.len()` is the length.

The type of `s`, `&[i32]`, no longer mentions a length, so one function can take slices of any
size. A slice cannot grow: it does not own the elements and does not know what lies beyond them.
For a larger slice, go back to the array and slice it again.
