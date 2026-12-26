// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/user-defined-types/named-structs.md): one person, who is to
// get a third field.

struct Person {
    name: String,
    age: u8,
}

fn describe(person: &Person) {
    println!("{} is {} years old", person.name, person.age);
}

fn main() {
    let peter = Person {
        name: String::from("Peter"),
        age: 27,
    };
    describe(&peter);
}
