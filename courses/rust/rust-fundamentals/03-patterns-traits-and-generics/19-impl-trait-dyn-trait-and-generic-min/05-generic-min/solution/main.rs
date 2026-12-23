// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/solution.md): the solution on the page, with its
// mdbook include directive expanded, a `main` in place of the tests, and without the allow
// attribute.

use std::cmp::Ordering;

fn min<T: Ord>(l: T, r: T) -> T {
    match l.cmp(&r) {
        Ordering::Less | Ordering::Equal => l,
        Ordering::Greater => r,
    }
}

fn main() {
    println!("{} {} {}", min(0, 10), min('7', '1'), min("hello", "goodbye"));
}
