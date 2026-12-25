// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/exercise.md): the stub on the page, with a `main`
// in place of the tests and the `use` of `Ordering` moved to the instructions.

// TODO: implement the `min` function used in `main`.

fn main() {
    println!("{} {} {}", min(0, 10), min('7', '1'), min("hello", "goodbye"));
}
