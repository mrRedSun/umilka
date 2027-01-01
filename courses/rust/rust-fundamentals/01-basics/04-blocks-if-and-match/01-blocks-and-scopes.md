---
id: blocks-and-scopes
kind: explainer
title: Blocks and scopes
---

An _expression_ is a piece of code that has a value, such as `7`, `a + b` or a call of a function. A
block, which is the code between two braces `{}`, can have a value too. It is the value of the
expression at its end:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/blocks-and-scopes.md).
#
fn main() {
    let z = 13;
    let x = {
        let y = 10;
        dbg!(y);
        z - y
    };
    dbg!(x);
    // dbg!(y);
}
```

`dbg!` is a macro for quick debugging: it prints an expression with its value, file and line,
and gives the value back. It writes to the error output, so after **Run** look under **Error
output (stderr)**.

If the last expression ends with `;`, the value of the block is `()`, the unit type, which means
"no value". Add `;` after `z - y` and run it again.

A variable exists from its `let` to the end of the block that the `let` is in, which is called its
_scope_. Remove the `//` from the last line to see that `y` no longer exists after its block.

Code in a block can use the variables around it, as this block uses `z`, and it can assign to one that
is `mut`. Only `let` makes a new variable. When that `let` reuses a name from outside, the new variable
_shadows_ the old one until the block ends, and the old one is unchanged:

```rust,editable
# // Original to this course.
fn main() {
    let a = 1;
    {
        let a = a * 10;
        println!("inside: {a}");
    }
    println!("outside: {a}");
}
```

:::details{summary="More to explore"}
Values are dropped when their scope ends, even if their bytes are still on the stack. A later
module shows what dropping does for values that own memory.
:::
