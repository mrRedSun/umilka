// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/control-flow-basics/match.md): the match on `val` is to move
// into a function that returns the word instead of printing it.

fn word(val: i32) -> &'static str {
    todo!("Return the word for {val}")
}

fn main() {
    println!("{}", word(1));
    println!("{}", word(10));
    println!("{}", word(100));
    println!("{}", word(7));
}
