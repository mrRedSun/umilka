---
id: values
kind: explainer
title: Values
---

Here are some basic built-in types. A _literal_ is a value written out in a program, and each type
has its own way to write one.

|                        | Types                                      | Literals                       |
| ---------------------- | ------------------------------------------ | ------------------------------ |
| Signed integers        | `i8`, `i16`, `i32`, `i64`, `i128`, `isize` | `-10`, `0`, `1_000`, `123_i64` |
| Unsigned integers      | `u8`, `u16`, `u32`, `u64`, `u128`, `usize` | `0`, `123`, `10_u16`           |
| Floating point numbers | `f32`, `f64`                               | `3.14`, `-10.0e20`, `2_f32`    |
| Single characters      | `char`                                     | `'a'`, `'α'`, `'∞'`            |
| Booleans               | `bool`                                     | `true`, `false`                |

What to look at when you write a literal:

- `7` is an integer, and `7.0` is a floating point number. Rust does not turn one into the other for
  you.
- A type can stand at the end of a number: `123_i64` is an `i64`, and `2_f32` is an `f32` even without
  a decimal point.
- Single quotes make a `char`, which is exactly one character. Double quotes make a string, even when
  there is only one character between them.

Signed integers can be negative, and unsigned ones start at 0. The number in the name of a type is its
width in bits, and a wider type holds larger numbers. The types have widths as follows:

- `iN`, `uN`, and `fN` are _N_ bits wide,
- `isize` and `usize` are the width of a pointer,
- `char` is 32 bits wide,
- `bool` is 8 bits wide.

A pointer is the address of a place in memory. Floating point numbers can be very large, but they keep
only so many digits and round the rest, so use an integer for what has to be exact.

:::note
Your programs here are compiled for WebAssembly (`wasm32-wasip1`), where a pointer is 32 bits
wide. So `isize` and `usize` are 32 bits on this platform. On a typical 64-bit desktop they
are 64 bits.
:::

:::details{summary="More to explore"}
All underscores in numbers can be left out; they are for legibility only. So `1_000` can be
written as `1000` (or `10_00`), and `123_i64` can be written as `123i64`.
:::
