---
id: if-expressions
kind: explainer
title: if expressions
---

You use
[`if` expressions](https://doc.rust-lang.org/reference/expressions/if-expr.html#if-expressions)
exactly like `if` statements in other languages:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/if.md).
#
fn main() {
    let x = 10;
    if x == 0 {
        println!("zero!");
    } else if x < 100 {
        println!("biggish");
    } else {
        println!("huge");
    }
}
```

The condition needs no parentheses, and the braces are always required.

In addition, you can use `if` as an expression. The last expression of each block becomes the
value of the `if` expression:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/if.md).
#
fn main() {
    let x = 10;
    let size = if x < 20 { "small" } else { "large" };
    println!("number size: {}", size);
}
```

Because an `if` expression has one type, both of its blocks must have the same type. And a `let`
with an `if` is still a `let`, so it ends with `;`. Remove the `;` at the end of the `let size`
line and press **Run** to see the error.
