// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/generic-functions.md): the two hand-written
// versions of `pick` from the instructor notes, with a `main` that calls them.

fn pick_i32(cond: bool, left: i32, right: i32) -> i32 {
    if cond { left } else { right }
}

fn pick_char(cond: bool, left: char, right: char) -> char {
    if cond { left } else { right }
}

fn main() {
    println!("{} {}", pick_i32(true, 222, 333), pick_char(false, 'L', 'R'));
}
