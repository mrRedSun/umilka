---
id: if-let-and-while-let
kind: explainer
title: if let and while let
---

Rust has a few control-flow constructs that use patterns: `if let`, `while let` and `let else`.

They are most often used with two enums of the standard library. An `Option` is `Some(value)` when there
is a value, and `None` when there is not. `text.find(' ')` in lesson 10 returned one. A `Result` is
`Ok(value)` when something worked, and `Err(error)` when it did not. These variants are so common that
they are written without the name of their enum.

The angle brackets say what is inside: an `Option<usize>` holds a `usize` or nothing, and a
`Result<u32, String>` holds a `u32` or, as its error, a `String`.

The [`if let` expression](https://doc.rust-lang.org/reference/expressions/if-expr.html#if-let-expressions)
runs code only when a value matches a pattern:

```rust,editable
# // Copyright 2025 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/pattern-matching/let-control-flow/if-let.md): the
# // duration is printed instead of slept, since programs here cannot sleep.
#
use std::time::Duration;

fn sleep_for(secs: f32) {
    let result = Duration::try_from_secs_f32(secs);

    if let Ok(duration) = result {
        println!("would sleep for {duration:?}");
    }
}

fn main() {
    sleep_for(-10.0);
    sleep_for(0.8);
}
```

`Duration::try_from_secs_f32` makes a length of time from a number of seconds. That does not work for a
negative number, so it gives a `Result`, and only the second call prints a line.

Unlike `match`, `if let` need not cover every case, which makes it shorter when only one case
matters. It has no guard like an arm of a `match`, but `&&` joins another condition to it:
`if let Ok(d) = result && d.as_millis() > 500` runs its code only for a length of more than 500
milliseconds. With an `else` it becomes an expression with a value.

Like `if let`, [`while let`](https://doc.rust-lang.org/reference/expressions/loop-expr.html#predicate-pattern-loops)
tests a value against a pattern, again and again:

```rust,editable
# // Copyright 2025 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/let-control-flow/while-let.md).
#
fn main() {
    let mut name = String::from("Comprehensive Rust 🦀");
    while let Some(c) = name.pop() {
        dbg!(c);
    }
    // (There are more efficient ways to reverse a string!)
}
```

[`String::pop`](https://doc.rust-lang.org/stable/std/string/struct.String.html#method.pop) returns
`Some(c)` until the string is empty, and then `None`, which ends the loop. It does the same as a
`loop` with an `if let` that breaks when there is no value.
