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
- Statements end with [`;`](code:).
- [`println`](code:println!) is a macro, indicated by the `!` in the invocation.
- [Rust strings](<code:"Hello 🌍!">) are UTF-8 encoded and can contain any Unicode character.

:::details{summary="More to explore"}
Rust looks a lot like other languages in the C, C++ and Java tradition. It is imperative
and does not reinvent things unless it has to.

`println!` is a macro because it takes a variable number of arguments, checked against the
format string at compile time. A regular function cannot do that: Rust has no function
overloading and no variadic functions. Otherwise you can treat it like a function call.
:::
