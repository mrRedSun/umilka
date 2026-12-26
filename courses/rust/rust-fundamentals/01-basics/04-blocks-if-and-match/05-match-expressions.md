---
id: match-expressions
kind: explainer
title: match expressions
---

`match` checks a value against one or more options:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/match.md).
#
fn main() {
    let val = 1;
    match val {
        1 => println!("one"),
        10 => println!("ten"),
        100 => println!("one hundred"),
        _ => {
            println!("something else");
        }
    }
}
```

Each line between the braces is an _arm_: a value to compare with, then `=>`, then what to do. The arms
are tried from top to bottom, and only the first one that matches runs. `_` matches anything. What
comes after `=>` is one expression or a block.

Like `if`, `match` takes on the value of the arm it chooses:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/match.md).
#
fn main() {
    let flag = true;
    let val = match flag {
        true => 1,
        false => 0,
    };
    println!("The value of {flag} is {val}");
}
```

The arms of a `match` must cover every possible value, or it ends with an arm for all the rest, such
as `_`. A `bool` has two values, so `true` and `false` cover them all. Delete the `false`
arm and press **Run** to see the compiler say so.

:::details{summary="More to explore"}
With several cases, `match` is shorter than a chain of `if`, `else if` and `else`. It can do much
more than compare with literals: matching on the shape of values, and adding conditions to arms,
comes in a later module.
:::
