---
id: macros
kind: explainer
title: Macros
---

You have called macros since the first lesson. The compiler puts longer code in the place of each call,
so a macro can do what a function cannot, such as take any number of values. The _standard library_,
which is the code that comes with Rust, has a few that you will use all the time:

- `println!(format, ..)` prints a line to the output, formatted as
  [`std::fmt`](https://doc.rust-lang.org/std/fmt/index.html) describes.
- `format!(format, ..)` works just like `println!`, but returns the text as a `String` instead
  of printing it. A `String` is text that a program puts together while it runs.
- `dbg!(expression)` prints the value of the expression to the error output, and returns it.
- `todo!()` marks code that is not written yet. If it runs, the program panics.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/macros.md).
#
fn factorial(n: u32) -> u32 {
    let mut product = 1;
    for i in 1..=n {
        product *= dbg!(i);
    }
    product
}

fn fizzbuzz(n: u32) -> u32 {
    todo!()
}

fn main() {
    let n = 4;
    println!("{n}! = {}", factorial(n));
}
```

After **Run**, the program's output shows `4! = 24`, and **Error output (stderr)** shows each
value `dbg!` saw. `dbg!(i)` gives `i` back, so it can wrap a value in the middle of an expression
without changing what the program does.

What matters here is that these conveniences exist and how to use them, not how they are defined.
This course does not cover writing your own macros.

:::details{summary="More to explore"}
A few more from the standard library:
[`assert!`](https://doc.rust-lang.org/stable/std/macro.assert.html) and its relatives check a
condition, and are used heavily in tests.
[`unreachable!`](https://doc.rust-lang.org/stable/std/macro.unreachable.html) marks code that
should never run. [`eprintln!`](https://doc.rust-lang.org/stable/std/macro.eprintln.html) prints a
line to the error output.
:::
