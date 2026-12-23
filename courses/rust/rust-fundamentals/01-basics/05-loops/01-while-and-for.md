---
id: while-and-for
kind: explainer
title: while and for
---

There are three looping keywords in Rust: `while`, `loop` and `for`.

The [`while` keyword](https://doc.rust-lang.org/reference/expressions/loop-expr.html#predicate-loops)
works much like in other languages, running the loop body as long as the condition is true:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/loops.md).
#
fn main() {
    let mut x = 200;
    while x >= 10 {
        x = x / 2;
    }
    dbg!(x);
}
```

The [`for` loop](https://doc.rust-lang.org/std/keyword.for.html) goes over a range of values, or
the items in a collection:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/loops/for.md).
#
fn main() {
    for x in 1..5 {
        dbg!(x);
    }

    for elem in [2, 4, 8, 16, 32] {
        dbg!(elem);
    }
}
```

The range `1..5` stops before 5, so the first loop counts only to 4. Write `1..=5` for a range
that includes its end. As before, `dbg!` prints under **Error output (stderr)**.

:::details{summary="More to explore"}
Under the hood, `for` loops use iterators to go over ranges and collections. A later module covers
iterators in depth.
:::
