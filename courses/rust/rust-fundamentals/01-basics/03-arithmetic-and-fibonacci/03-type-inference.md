---
id: type-inference
kind: explainer
title: Type inference
---

Rust looks at how a variable is _used_ to determine its type:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/types-and-values/inference.md).
#
fn takes_u32(x: u32) {
    println!("u32: {x}");
}

fn takes_i8(y: i8) {
    println!("i8: {y}");
}

fn main() {
    let x = 10;
    let y = 20;

    takes_u32(x);
    takes_i8(y);
    // takes_u32(y);
}
```

Variables declared like this do not have some dynamic "any" type. The compiler works out a
single static type for each one, and the machine code is the same as if you had written the
type yourself. Uncomment [the last line](<code:// takes_u32(y);>) to see what happens when one
variable would need two types.

When nothing constrains an integer literal, Rust defaults to `i32`; error messages sometimes
show this as `{integer}`. Floating-point literals default to `f64`. Rust never converts
between them implicitly, so [this program](block:float-and-integer) does not compile:

```rust,compile_fail=E0277,name=float-and-integer
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/types-and-values/inference.md).
#
fn main() {
    let x = 3.14;
    let y = 20;
    assert_eq!(x, y);
    // ERROR: no implementation for `{float} == {integer}`
}
```

The compiler reports two errors here, `E0277` (no such comparison) and `E0308` (mismatched
types). Both have the same cause: [a float and an integer](<code:x, y>) cannot be compared.
