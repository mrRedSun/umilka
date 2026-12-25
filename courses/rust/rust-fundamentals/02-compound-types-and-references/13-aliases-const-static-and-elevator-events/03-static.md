---
id: static
kind: explainer
title: static
---

A `static` is a variable that lives for the whole run of the program:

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

It looks like a `const`. The difference is that the value of a `const` is put wherever its name stands,
while a `static` has one place in memory. Few programs need that, so use a `const` unless you do. The
[text that proposed the two](https://rust-lang.github.io/rfcs/0246-const-vs-static.html) says more.

A `static` also looks like the global variables of other languages, but it cannot change. Any part of
the program could read it at any time, also while another part is just changing it. There are types that
make such changes safe, and they come much later. Until then, keep a value that changes in a variable of
a function, and pass references to it.
