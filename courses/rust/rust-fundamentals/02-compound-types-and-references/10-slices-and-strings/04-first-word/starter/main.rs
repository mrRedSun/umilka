// Copyright 2022 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/testing/unit-tests.md): the body of each arm is a `todo!`,
// and `main` prints the first word instead of the tests checking it.

fn first_word(text: &str) -> &str {
    match text.find(' ') {
        Some(idx) => todo!("The text before position {idx}"),
        None => todo!("There is no space in {text:?}"),
    }
}

fn main() {
    println!("first word: {}", first_word("Hello World"));
}
