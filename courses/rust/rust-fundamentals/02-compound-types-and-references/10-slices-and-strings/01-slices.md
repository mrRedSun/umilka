---
id: slices
kind: explainer
title: Slices
---

A slice is a reference to elements that stand side by side in an array:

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
index in brackets, and like any range, the end is not included. Leave out the start to begin at 0,
and the end to go to the last element: `&a[..2]`, `&a[2..]`, and `&a[..]` for all of it. The ends can
also be worked out: `&a[n..n + 2]` is two elements, beginning at index `n`. `a.len()` is the number
of elements in `a`, as a `usize`.

The type of `s`, `&[i32]`, no longer mentions a length, so one function can take slices of any size.
Where a slice is expected, a reference to a whole array will do as well: `&a` means the same as
`&a[..]` there. What works on the array works on the slice too: `s.len()` is 2, `&s[1..]` is a slice
of the slice, and `for n in s` goes through its elements, where each `n` is a reference, `&i32`.

A slice cannot grow: it does not own the elements and does not know what lies beyond
them. For a larger slice, go back to the array and slice it again.
