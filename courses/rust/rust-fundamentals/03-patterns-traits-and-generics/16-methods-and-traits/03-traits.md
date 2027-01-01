---
id: traits
kind: explainer
title: Traits
---

A _trait_ is a list of methods that different types can have in common. Some languages call this an
interface:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/methods-and-traits/traits.md): a hidden empty `main`, which
# // mdbook adds by itself.
#
trait Pet {
    /// Return a sentence from this pet.
    fn talk(&self) -> String;

    /// Print a string to the terminal greeting this pet.
    fn greet(&self);
}
#
# fn main() {}
```

A trait lists the methods a type must have to implement it. `impl Trait for Type { ... }`
implements one:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/traits/implementing.md).
#
trait Pet {
    fn talk(&self) -> String;

    fn greet(&self) {
        println!("Oh you're a cutie! What's your name? {}", self.talk());
    }
}

struct Dog {
    name: String,
    age: i8,
}

impl Pet for Dog {
    fn talk(&self) -> String {
        format!("Woof, my name is {}!", self.name)
    }
}

fn main() {
    let fido = Dog { name: String::from("Fido"), age: 5 };
    dbg!(fido.talk());
    fido.greet();
}
```

A trait can provide a default implementation of a method, as `greet` does here, and the default
can use the trait's other methods. `Dog` writes only `talk` and gets `greet`. An
`impl` that does write a `greet` of its own replaces the default for that type.

Having the right methods is not enough: a `Cat` with a `talk` method is
not a `Pet` until it has an `impl Pet for Cat` block. A type can have many `impl` blocks, for its
own methods and for any number of traits.
