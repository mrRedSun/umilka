// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/control-flow-basics/macros.md): `fizzbuzz` returns the word
// as a `String`, and `main` prints it for 1 to 15.

fn fizzbuzz(n: u32) -> String {
    if n % 3 == 0 && n % 5 == 0 {
        format!("FizzBuzz")
    } else if n % 3 == 0 {
        format!("Fizz")
    } else if n % 5 == 0 {
        format!("Buzz")
    } else {
        format!("{n}")
    }
}

fn main() {
    for n in 1..=15 {
        println!("{}", fizzbuzz(n));
    }
}
