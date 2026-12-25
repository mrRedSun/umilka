// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/methods-and-traits/traits/implementing.md): a `Cat`, as in
// the instructor notes, still without its `impl Pet`.

trait Pet {
    fn talk(&self) -> String;

    fn greet(&self) {
        println!("Oh you're a cutie! What's your name? {}", self.talk());
    }
}

struct Cat {
    name: String,
}

fn main() {
    let tom = Cat { name: String::from("Tom") };
    tom.greet();
}
