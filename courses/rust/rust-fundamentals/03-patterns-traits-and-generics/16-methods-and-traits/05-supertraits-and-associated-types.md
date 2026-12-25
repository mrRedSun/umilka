---
id: supertraits-and-associated-types
kind: explainer
title: Supertraits and associated types
---

A trait can require that types implementing it implement other traits too, its _supertraits_.
Here, every type that implements `Pet` must also implement `Animal`:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/traits/supertraits.md).
#
trait Animal {
    fn leg_count(&self) -> u32;
}

trait Pet: Animal {
    fn name(&self) -> String;
}

struct Dog(String);

impl Animal for Dog {
    fn leg_count(&self) -> u32 {
        4
    }
}

impl Pet for Dog {
    fn name(&self) -> String {
        self.0.clone()
    }
}

fn main() {
    let puppy = Dog(String::from("Rex"));
    println!("{} has {} legs", puppy.name(), puppy.leg_count());
}
```

This is sometimes called trait inheritance, but it is not inheritance as in object-oriented
languages: it only adds a requirement for the implementations.

An _associated type_ is a type that the trait leaves open and each implementation fills in:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/traits/associated-types.md).
#
#[derive(Debug)]
struct Meters(i32);
#[derive(Debug)]
struct MetersSquared(i32);

trait Multiply {
    type Output;
    fn multiply(&self, other: &Self) -> Self::Output;
}

impl Multiply for Meters {
    type Output = MetersSquared;
    fn multiply(&self, other: &Self) -> Self::Output {
        MetersSquared(self.0 * other.0)
    }
}

fn main() {
    println!("{:?}", Meters(10).multiply(&Meters(20)));
}
```

The implementer chooses the associated type, not the caller, which is why they are also called
output types. Many standard traits have them, including the arithmetic operators and `Iterator`.
