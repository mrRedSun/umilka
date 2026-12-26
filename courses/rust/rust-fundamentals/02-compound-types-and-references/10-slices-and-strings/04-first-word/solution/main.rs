// Copyright 2022 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/testing/unit-tests.md): `main` prints the first word instead
// of the tests checking it, and `None` returns `text` itself, which is already a `&str`.

fn first_word(text: &str) -> &str {
    match text.find(' ') {
        Some(idx) => &text[..idx],
        None => text,
    }
}

fn main() {
    println!("first word: {}", first_word("Hello World"));
}
