---
id: named-structs
kind: explainer
title: Named structs
---

Like C and C++, Rust has custom structs:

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

A struct needs no `typedef`, as in C, and there is no inheritance between structs, as in C++.
When variables already have the names of the fields, `Person { name, age }` is short for
`Person { name: name, age: age }`. Fields have no default values; a later module shows the
`Default` trait, which provides them.
