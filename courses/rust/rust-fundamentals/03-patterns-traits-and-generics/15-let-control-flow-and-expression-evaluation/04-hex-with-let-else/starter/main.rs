// Copyright 2025 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/pattern-matching/let-control-flow/let-else.md): the last
// step is left for the learner, and `main` tries a second string.

fn hex_or_die_trying(maybe_string: Option<String>) -> Result<u32, String> {
    let s = if let Some(s) = maybe_string {
        s
    } else {
        return Err(String::from("got None"));
    };

    let first_byte_char = if let Some(first) = s.chars().next() {
        first
    } else {
        return Err(String::from("got empty string"));
    };

    todo!("The digit of {first_byte_char:?}, with let else")
}

fn main() {
    println!("result: {:?}", hex_or_die_trying(Some(String::from("foo"))));
    println!("result: {:?}", hex_or_die_trying(Some(String::from("xyz"))));
}
