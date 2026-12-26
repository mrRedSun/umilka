---
id: arithmetic
kind: explainer
title: Arithmetic
---

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/types-and-values/arithmetic.md).
#
fn interproduct(a: i32, b: i32, c: i32) -> i32 {
    return a * b + b * c + c * a;
}

fn main() {
    println!("result: {}", interproduct(120, 100, 248));
}
```

This is the first function other than `main` you have seen, but the meaning should be clear:
it takes [three integers](<code:a: i32, b: i32, c: i32>) and returns an integer. Functions are
covered in more detail later. Arithmetic works much like in other languages, with similar
precedence.

What about integer overflow? In C and C++, overflow of _signed_ integers is undefined
behaviour. In Rust, it is defined. Here is [the same program with `i16`](block:overflow), which is
too small for the result:

```rust,editable,should_panic,name=overflow
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/types-and-values/arithmetic.md): i32 changed to i16 to show
# // the overflow, as the instructor notes suggest.
#
fn interproduct(a: i16, b: i16, c: i16) -> i16 {
    return a * b + b * c + c * a;
}

fn main() {
    println!("result: {}", interproduct(120, 100, 248));
}
```

Programs on this platform are built like a debug build, so
[the overflow](<code:a * b + b * c + c * a>) is checked and the program panics. A release build
would wrap around instead. Rust also offers explicit overflowing, saturating and wrapping
arithmetic through methods, for example
`(a * b).saturating_add(b * c).saturating_add(c * a)`.

:::details{summary="More to explore"}
The compiler detects overflow in constant expressions at compile time. That is why the
example needs a separate function: written inline in `main`, `120 * 100 + ...` with `i16`
literals would not compile at all.
:::
