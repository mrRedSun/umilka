---
id: strings
kind: explainer
title: Strings
---

Now the two string types in Rust make sense:

- `&str` is a slice of text: a reference to text that is stored somewhere else.
- `String` holds text of its own, so it can change and grow.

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
`String::from` makes a `String` from one, and `String::new()` makes an empty one. In such a name, the
type that the function belongs to stands before `::`. `format!` makes a `String` too. `push_str` adds
text to the end of a `String`, and `push` adds one character.

A `&str` can be borrowed from a `String` with `&`, and a range picks part of it, or of another
`&str`: `&s1[..3]` is `"Wor"`. The range counts bytes, not characters, and so does `s1.len()`. Rust
stores text in a form called UTF-8, in which `a` takes one byte, `é` takes two and an emoji takes four.
A range that ends in the middle of a character panics.

:::details{summary="More to explore"}
If you know C++, `&str` is like `std::string_view`, except that it always points at a valid
string, and `String` is like `std::string`, except that it only holds UTF-8.

`b"abc"` is a byte string, a `&[u8; 3]` rather than a `&str`. `r"\n"` is a raw string, where a
backslash is just a backslash, and `r#"..."#` lets a raw string contain `"`.
:::
