// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/references/slices.md): the array is sliced in a function
// that leaves out its first and last elements.

fn middle(values: &[i32]) -> &[i32] {
    todo!("All of {values:?} but the first and the last")
}

fn main() {
    let a = [10, 20, 30, 40, 50, 60];
    println!("middle: {:?}", middle(&a));
}
