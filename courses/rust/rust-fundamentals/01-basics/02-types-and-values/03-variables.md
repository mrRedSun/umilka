---
id: variables
kind: explainer
title: Variables
---

Rust provides type safety via static typing. Variable bindings are made with `let`:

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

The [`i32`](code:) is the type of the variable. It must be known at compile time, but type
inference, covered in the next lesson, lets you leave it out in many cases.

:::tip
Uncomment [the two lines](<code:// x = 20;>) and press **Run**. The compiler refuses the
assignment: variables are immutable by default. You will fix exactly this in the next step.

Warnings are switched on for this example. Add `mut` to a variable you never change, and the
compiler warns that it does not need to be mutable.
:::
