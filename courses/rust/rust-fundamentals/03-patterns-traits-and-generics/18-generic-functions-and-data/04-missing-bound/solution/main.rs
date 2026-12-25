// Copyright 2022 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/trait-bounds.md): a function like `duplicate`
// that also prints its value, with both of its bounds.

fn twice<T: Clone + std::fmt::Debug>(a: T) -> String {
    let copy = a.clone();
    format!("{a:?} and {copy:?}")
}

fn main() {
    println!("{}", twice(7));
    println!("{}", twice("hi"));
}
