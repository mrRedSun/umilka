---
id: loop-break-continue
kind: explainer
title: loop, break and continue
---

The [`loop` expression](https://doc.rust-lang.org/std/keyword.loop.html) just loops forever,
until a `break`:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/loops/loop.md).
#
fn main() {
    let mut i = 0;
    loop {
        i += 1;
        dbg!(i);
        if i > 100 {
            break;
        }
    }
}
```

`loop` works like a `while true` loop. `i += 1` is short for `i = i + 1`, and the other operators have
such a short form too: `x *= 2` is `x = x * 2`.

:::warning
A `loop` without a `break` really does run forever. Try it: replace the whole body of `main` with
`loop {}` and press **Run**. Programs here get 5 seconds, and then the page stops yours and says
so.
:::

To go on with the next round of a loop at once, use
[`continue`](https://doc.rust-lang.org/reference/expressions/loop-expr.html#continue-expressions).
To leave any kind of loop early, use
[`break`](https://doc.rust-lang.org/reference/expressions/loop-expr.html#break-expressions):

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/break-continue.md).
#
fn main() {
    let mut i = 0;
    loop {
        i += 1;
        if i > 5 {
            break;
        }
        if i % 2 == 0 {
            continue;
        }
        dbg!(i);
    }
}
```

`%` gives the remainder of a division: `7 % 2` is 1 and `8 % 2` is 0. So `i % 2 == 0` is true when `i`
is even, and this loop shows only the odd numbers.

With `loop`, `break` can take a value, which becomes the value of the whole `loop` expression:

```rust,editable
# // Original to this course.
fn main() {
    let mut n = 1;
    let first_over_100 = loop {
        n = n * 3;
        if n > 100 {
            break n;
        }
    };
    println!("{first_over_100}");
}
```

Only `loop` can have a value this way. A `while` or `for` loop can also end because its condition
fails or its items run out, and then there would be no value to give.
