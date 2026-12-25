---
id: strings
kind: explainer
title: Strings
---

Now the two string types in Rust make sense:

- `&str` is a slice of UTF-8 encoded bytes, much like `&[u8]`.
- `String` is an owned buffer of UTF-8 encoded bytes, much like `Vec<T>`, which comes later.

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/strings.md).
#
fn main() {
    let s1: &str = "World";
    println!("s1: {s1}");

    let mut s2: String = String::from("Hello ");
    println!("s2: {s2}");

    s2.push_str(s1);
    println!("s2: {s2}");

    let s3: &str = &s2[2..9];
    println!("s3: {s3}");
}
```

A string literal such as `"World"` is a `&str` whose bytes are stored in the program itself.
`String::from` makes a `String` from one, and `String::new()` makes an empty one; `push` and
`push_str` add to it. `format!` makes a `String` too.

A `&str` can be borrowed from a `String` with `&`, and a range picks part of it. The range counts
bytes, not characters, and a range that ends in the middle of a character panics.

:::details{summary="More to explore"}
If you know C++, `&str` is like `std::string_view`, except that it always points at a valid
string, and `String` is like `std::string`, except that it only holds UTF-8.

`b"abc"` is a byte string, a `&[u8; 3]` rather than a `&str`. `r"\n"` is a raw string, where a
backslash is just a backslash, and `r#"..."#` lets a raw string contain `"`.
:::
