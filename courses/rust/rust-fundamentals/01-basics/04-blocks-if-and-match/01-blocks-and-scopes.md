---
id: blocks-and-scopes
kind: explainer
title: Blocks and scopes
---

A block contains a sequence of expressions, enclosed in braces `{}`. The final expression of a
block determines the value and type of the whole block:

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

A variable's scope ends with the block it was declared in. Uncomment the last line to see that
`y` no longer exists after its block.

A `let` inside a block can reuse a name from outside. The new variable _shadows_ the old one
until the block ends, and the old one is unchanged:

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
