// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/methods-and-traits/traits/associated-types.md): the two
// newtypes without `Debug`, and a function in place of the trait.

struct Meters(i32);
struct MetersSquared(i32);

fn area(width: &Meters, height: &Meters) -> MetersSquared {
    MetersSquared(width.0 * height.0)
}

fn main() {
    let width = Meters(10);
    let height = Meters(20);
    println!("area: {} square meters", area(&width, &height).0);
}
