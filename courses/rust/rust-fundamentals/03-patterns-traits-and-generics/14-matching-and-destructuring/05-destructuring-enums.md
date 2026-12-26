---
id: destructuring-enums
kind: explainer
title: Destructuring enums
---

Patterns also give names to the data inside an enum's variants. This is how you look inside your
own types:

```rust,editable
# // Copyright 2022 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/destructuring-enums.md).
#
enum Result {
    Ok(i32),
    Err(String),
}

fn divide_in_two(n: i32) -> Result {
    if n % 2 == 0 {
        Result::Ok(n / 2)
    } else {
        Result::Err(format!("cannot divide {n} into two equal parts"))
    }
}

fn main() {
    let n = 100;
    match divide_in_two(n) {
        Result::Ok(half) => println!("{n} divided in two is {half}"),
        Result::Err(msg) => println!("sorry, an error happened: {msg}"),
    }
}
```

In the first arm, `half` is bound to the number inside `Ok`, and in the second, `msg` to the
message inside `Err`. The data in a variant can only be reached through a pattern like these.

A `match` can also look at a value through a reference, such as a parameter `result: &Result`. The
patterns stay the same, and the names in them are then references to the data, so nothing is taken out
of the value. You can multiply two such numbers or compare them with `==` without writing a `*`.

The compiler checks that a `match` covers every variant. Add a third variant to the enum and
press **Run**: it names each `match` that is now incomplete. A variant with named fields is
matched like a struct: `Shape::Rectangle { width, height } => ...`.
