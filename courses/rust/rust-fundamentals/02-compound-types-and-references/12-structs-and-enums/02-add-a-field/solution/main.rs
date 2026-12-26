// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/user-defined-types/named-structs.md): one person, with a
// third field.

struct Person {
    name: String,
    age: u8,
    language: String,
}

fn describe(person: &Person) {
    println!("{} is {} years old and writes {}", person.name, person.age, person.language);
}

fn main() {
    let peter = Person {
        name: String::from("Peter"),
        age: 27,
        language: String::from("Rust"),
    };
    describe(&peter);
}
