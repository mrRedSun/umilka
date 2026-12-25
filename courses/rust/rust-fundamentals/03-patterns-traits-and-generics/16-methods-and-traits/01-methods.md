---
id: methods
kind: explainer
title: Methods
---

Rust lets you attach functions to your own types. You do this with an `impl` block:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/methods.md).
#
#[derive(Debug)]
struct CarRace {
    name: String,
    laps: Vec<i32>,
}

impl CarRace {
    // No receiver, a static method
    fn new(name: &str) -> Self {
        Self { name: String::from(name), laps: Vec::new() }
    }

    // Exclusive borrowed read-write access to self
    fn add_lap(&mut self, lap: i32) {
        self.laps.push(lap);
    }

    // Shared and read-only borrowed access to self
    fn print_laps(&self) {
        println!("Recorded {} laps for {}:", self.laps.len(), self.name);
        for (idx, lap) in self.laps.iter().enumerate() {
            println!("Lap {idx}: {lap} sec");
        }
    }

    // Exclusive ownership of self (covered later)
    fn finish(self) {
        let total: i32 = self.laps.iter().sum();
        println!("Race {} is finished, total lap time: {}", self.name, total);
    }
}

fn main() {
    let mut race = CarRace::new("Monaco Grand Prix");
    race.add_lap(70);
    race.add_lap(68);
    race.print_laps();
    race.add_lap(71);
    race.print_laps();
    race.finish();
    // race.add_lap(42);
}
```

The first parameter, the _receiver_, says how a method gets the value it is called on:

- `&self` borrows it with a shared reference: the caller can use it again afterwards.
- `&mut self` borrows it with an exclusive reference: the caller can use it again afterwards.
- `self` takes ownership of it, and it is gone for the caller; a later module covers ownership.
  `mut self` does the same and lets the method change it.
- No receiver makes a static method, called on the type: `CarRace::new(...)`. A constructor is
  called `new` by convention.

`Self` is another name for the type of the `impl` block, and `self.laps` reads a field like any
struct. A method can also be called like a function, with the receiver passed in:
`CarRace::add_lap(&mut race, 20)`. Uncomment the last line to see that `finish` took `race` away.
`Vec` and the loop over `iter()` come in later lessons.
