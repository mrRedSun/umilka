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

`let (left, middle, right) = seq;` gives each part of the tuple its own variable. What stands between
`let` and `=` is a _pattern_: it has the shape of the value, with names in the places of its parts. The
plain name in `let x = 5;` is a pattern too, the simplest one.

Change the pattern to `(left, right)` and press **Run**: the compiler says the shapes do not
match. Patterns can also choose between values, which a later module covers.
