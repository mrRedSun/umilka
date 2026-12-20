---
id: variables
kind: explainer
title: Variables
---

Rust provides type safety via static typing. Variable bindings are made with `let`:

```rust,editable,warnunused
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
#
fn main() {
    let x: i32 = 10;
    println!("x: {x}");
    // x = 20;
    // println!("x: {x}");
}
```

The `i32` is the type of the variable. It must be known at compile time, but type inference,
covered later in this lesson, lets you leave it out in many cases.

:::tip
Uncomment the two lines and press **Run**. Variables are immutable by default, so the
compiler refuses the assignment. Add `mut` (`let mut x: i32 = 10;`) and run again.

Warnings are switched on for this example. Remove the assignment but keep `mut`, and the
compiler warns that the variable does not need to be mutable.
:::
