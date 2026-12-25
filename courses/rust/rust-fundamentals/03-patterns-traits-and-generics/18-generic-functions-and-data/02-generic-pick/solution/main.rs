// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/generic-functions.md): the generic `pick`, with a
// `main` that prints both picks on one line.

fn pick<T>(cond: bool, left: T, right: T) -> T {
    if cond { left } else { right }
}

fn main() {
    println!("{} {}", pick(true, 222, 333), pick(false, 'L', 'R'));
}
