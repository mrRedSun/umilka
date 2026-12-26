// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/references/dangling.md): `println!` in place of `dbg!`, and
// `x` declared outside the block, so that it lives as long as `x_ref`.

fn main() {
    let x = 10;
    let x_ref = { &x };
    println!("x: {x_ref}");
}
