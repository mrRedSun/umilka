---
id: static
kind: explainer
title: static
---

Static variables live for the whole run of the program, and therefore never move:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/static.md).
#
static VERSION: u32 = 314;

fn main() {
    println!("{VERSION}");
}
```

As the
[Rust RFC Book](https://rust-lang.github.io/rfcs/0246-const-vs-static.html) notes, a `static` is
not inlined where it is used: it has one place in memory for the whole run. That matters for
unsafe and embedded code. When a value needs no address of its own, `const` is generally
preferred.

A `static` looks like a global variable in C++, but a plain one cannot change: any part of the
program could read it at any time, from any thread. Changing one safely takes types such as a
`Mutex` or an atomic, which come much later. Until then, keep changing values in local variables
and pass references to them.
