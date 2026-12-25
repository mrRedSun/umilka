---
id: hello-world
kind: explainer
title: Hello, World
---

Let us jump into the simplest possible Rust program, a classic Hello World program:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/types-and-values/hello-world.md).
#
fn main() {
    println!("Hello 🌍!");
}
```

Press **Run**. What you see:

- Functions are introduced with [`fn`](code:).
- The [`main`](code:) function is the entry point of the program.
- Blocks are delimited by [curly braces](code:{) like in C and C++.
- Statements end with [`;`](code:), and run one after the other.
- [`println`](code:println!) is a macro, as the `!` says. Each call prints a line of its own.
- [Text in double quotes](<code:"Hello 🌍!">) is called a string. It can contain any character.

:::details{summary="More to explore"}
Rust looks a lot like C, C++ and Java, and does not reinvent things unless it has to.

`println!` is a macro because you can give it any number of values to print, and the compiler checks
that they fit the text. A Rust function cannot do that: it always takes the same number of values.
:::
