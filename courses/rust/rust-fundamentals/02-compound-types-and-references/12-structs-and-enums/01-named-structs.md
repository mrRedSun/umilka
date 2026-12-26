---
id: named-structs
kind: explainer
title: Named structs
---

A _struct_ is a type that you make yourself. It puts several values together, and gives each a name:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/named-structs.md).
#
struct Person {
    name: String,
    age: u8,
}

fn describe(person: &Person) {
    println!("{} is {} years old", person.name, person.age);
}

fn main() {
    let mut peter = Person {
        name: String::from("Peter"),
        age: 27,
    };
    describe(&peter);

    peter.age = 28;
    describe(&peter);

    let name = String::from("Avery");
    let age = 39;
    let avery = Person { name, age };
    describe(&avery);
}
```

`struct Person { ... }` makes the type. The values in it are its _fields_, each a name, a colon and a
type. `Person { name: ..., age: 27 }` makes one person, and has to give every field a value.
`person.name` reads a field, also when `person` is a reference, and `peter.age = 28` changes one.

When variables already have the names of the fields, `Person { name, age }` is short for
`Person { name: name, age: age }`.
