// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/methods-and-traits/traits/associated-types.md): a trait
// `Per` that divides by `Seconds`, in place of `Multiply`, implemented for `Meters`.

struct Meters(i32);
struct Seconds(i32);
struct MetersPerSecond(i32);

trait Per {
    type Output;
    fn per(&self, time: &Seconds) -> Self::Output;
}

impl Per for Meters {
    type Output = MetersPerSecond;
    fn per(&self, time: &Seconds) -> Self::Output {
        MetersPerSecond(self.0 / time.0)
    }
}

fn main() {
    let MetersPerSecond(speed) = Meters(100).per(&Seconds(20));
    println!("{speed} m/s");
}
