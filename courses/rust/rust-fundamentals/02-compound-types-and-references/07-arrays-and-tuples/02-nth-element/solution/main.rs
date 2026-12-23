// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/tuples-and-arrays/arrays.md): the array is read in a
// function that counts from 1, with the index fixed.

fn nth(values: [i8; 5], n: usize) -> i8 {
    values[n - 1]
}

fn main() {
    let a: [i8; 5] = [5, 4, 3, 2, 1];
    println!("first: {}, last: {}", nth(a, 1), nth(a, 5));
}
