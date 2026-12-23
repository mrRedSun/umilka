---
id: destructuring-structs
kind: explainer
title: Destructuring structs
---

Like tuples, structs can be taken apart by matching:

```rust,editable
# // Copyright 2022 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/destructuring-structs.md).
#
struct Move {
    delta: (i32, i32),
    repeat: u32,
}

#[rustfmt::skip]
fn main() {
    let m = Move { delta: (10, 0), repeat: 5 };

    match m {
        Move { delta: (0, 0), .. }        => println!("Standing still"),
        Move { delta: (x, 0), repeat }    => println!("{repeat} step x: {x}"),
        Move { delta: (0, y), repeat: 1 } => println!("Single step y: {y}"),
        _                                 => println!("Other move"),
    }
}
```

`delta: (x, 0)` is a pattern inside a pattern: it matches a `delta` whose second number is 0, and
names the first one `x`. `repeat` alone is short for `repeat: repeat`, and `..` skips the fields
that are not named. Change the numbers in `m` to reach the other arms.

A pattern can also stand where a function parameter is named, as long as it always matches:
`fn length(Move { delta, .. }: Move) -> i32` takes the `delta` out of its argument at once.

:::details{summary="More to explore"}
Try `match &m`. The patterns stay the same, but what they bind become shared references; with
`match &mut m`, exclusive ones. This is called match ergonomics.
:::
