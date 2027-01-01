// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/methods-and-traits/traits/associated-types.md): `Meters`
// alone, without `Debug` and the trait; `MetersSquared` and `area` are left for the learner.

struct Meters(i32);

fn main() {
    let width = Meters(10);
    let height = Meters(20);
    println!("area: {} square meters", area(&width, &height).0);
}
