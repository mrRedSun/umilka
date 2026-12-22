// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/types-and-values/variables.md): the assignment the
// instructor notes suggest fixing with `mut`, rewritten as a counter that does not compile.

fn main() {
    let count = 1;
    println!("count: {count}");
    count = count + 1;
    println!("count: {count}");
}
