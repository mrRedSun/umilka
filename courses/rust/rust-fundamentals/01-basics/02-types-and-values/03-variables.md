---
id: variables
kind: explainer
title: Variables
---

A variable is made with `let`. It has a type, which says what kind of value it holds, and which never
changes:

```rust,editable,warnunused
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/types-and-values/variables.md).
#
fn main() {
    let x: i32 = 10;
    println!("x: {x}");
    // x = 20;
    // println!("x: {x}");
}
```

The [`i32`](code:) is the type of the variable, here a whole number. The compiler has to know the
type, but it can often work it out from the value, so `let x = 10;` is right too. The next lesson says
more about that.

In the text of `println!`, `{x}` stands for the value of `x`. A line that begins with `//` is a
comment, which the compiler skips.

A variable keeps its first value, unless you say that it may change. The word for that is `mut`, for
mutable, and it goes after `let`. After `let mut lives = 3;` you can write `lives = 2;`. The second one
has no `let`, because it makes no new variable. It gives `lives` another value.

:::tip
Remove the `//` from [the two lines](<code:// x = 20;>) and press **Run**. The compiler refuses the
assignment, because `x` is immutable: it was declared without `mut`.

Warnings are switched on for this example. Add `mut` to a variable you never change, and the
compiler warns that it does not need to be mutable.
:::
