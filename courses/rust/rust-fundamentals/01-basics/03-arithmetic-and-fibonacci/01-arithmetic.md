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

This is the first function other than `main` that takes values and gives one back. Its _parameters_ are
[three integers](<code:a: i32, b: i32, c: i32>), each a name, a colon and a type. After `->` stands the
type of the result, and `return` gives the result to the caller. Arithmetic works much like in other
languages: `*` comes before `+`.

`{}` in the text of `println!` is a place for a value that comes after the text and a comma. The value
can be anything that prints, such as the result of a call.

What about integer overflow? Every integer type has a largest value: 255 for `u8`, 65,535 for `u16`,
and 4,294,967,295 for `u32`. Signed types use half of their range for negative numbers, so an `i16`
ends at 32,767 already. A result that is larger does not fit, and that is called _overflow_.
Here is [the same program with `i16`](block:overflow), which is too small for the result:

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

Rust notices [the overflow](<code:a * b + b * c + c * a>), and the program panics. That check costs a
little time, so it is usually off in a finished program that was built to be fast. There the number
would _wrap around_: after the largest value it goes on from the smallest.

A panic comes only when the program runs, because the result depends on what the function is given. A
number that you write down yourself is checked earlier: `let small: i8 = 200;` does not even compile,
since an `i8` ends at 127.

When one of these is what you want, ask for it: `a.wrapping_add(b)` adds and wraps around, and
`a.saturating_add(b)` stops at the largest value. A function that is called like this, with a dot after
a value, is a _method_ of that value's type.

:::details{summary="More to explore"}
The compiler detects overflow in constant expressions at compile time. That is why the
example needs a separate function: written inline in `main`, `120 * 100 + ...` with `i16`
literals would not compile at all.
:::
