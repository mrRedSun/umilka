// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/references/shared.md): the `*r = 'X'` the instructor notes
// suggest trying, in a program of its own, fixed by assigning to the variable itself.

fn main() {
    let mut letter = 'A';
    let r = &letter;
    println!("before: {r}");
    letter = 'B';
    println!("after: {letter}");
}
