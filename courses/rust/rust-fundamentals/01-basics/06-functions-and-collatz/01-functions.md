---
id: functions
kind: explainer
title: Functions
---

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/functions.md).
#
fn gcd(a: u32, b: u32) -> u32 {
    if b > 0 { gcd(b, a % b) } else { a }
}

fn main() {
    dbg!(gcd(143, 52));
}
```

This function calls itself to find the largest number that divides both `a` and `b`. Each parameter is
followed by its type, and `->` gives the return type.

The last expression in a function body becomes its return value: leave out the `;` after it.
`return` is for returning early. The earlier lessons used `return` at the end too, which works,
but the bare value is the usual style. Try rewriting `gcd` with `return` to see the difference.

A function with no return type returns the unit type, `()`. `main` is one.

A parameter is a variable of the function. Like any other, it can change only when it is `mut`:

```rust,editable
# // Original to this course.
fn count_down(mut from: u32) {
    while from > 0 {
        println!("{from}");
        from -= 1;
    }
}

fn main() {
    let start = 3;
    count_down(start);
    println!("start is still {start}");
}
```

The call copies the number, so the function changes its own copy, and `start` stays as it was.

There is only one function of each name, and a call has to give a value for every parameter.
