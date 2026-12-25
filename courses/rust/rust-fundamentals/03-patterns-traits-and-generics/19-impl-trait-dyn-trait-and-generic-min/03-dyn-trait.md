---
id: dyn-trait
kind: explainer
title: dyn Trait
---

Besides static dispatch through generics, Rust can use traits for dynamic dispatch, through
_trait objects_ whose concrete type is erased:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/dyn-trait.md).
#
struct Dog {
    name: String,
    age: i8,
}
struct Cat {
    lives: i8,
}

trait Pet {
    fn talk(&self) -> String;
}

impl Pet for Dog {
    fn talk(&self) -> String {
        format!("Woof, my name is {}!", self.name)
    }
}

impl Pet for Cat {
    fn talk(&self) -> String {
        String::from("Miau!")
    }
}

// Uses generics and static dispatch.
fn generic(pet: &impl Pet) {
    println!("Hello, who are you? {}", pet.talk());
}

// Uses type-erasure and dynamic dispatch.
fn dynamic(pet: &dyn Pet) {
    println!("Hello, who are you? {}", pet.talk());
}

fn main() {
    let cat = Cat { lives: 9 };
    let dog = Dog { name: String::from("Fido"), age: 5 };

    generic(&cat);
    generic(&dog);

    dynamic(&cat);
    dynamic(&dog);
}
```

`generic` is compiled once for `Cat` and once for `Dog`, and each version calls `talk` directly.
There is only one `dynamic`: it looks up `talk` at run time, in a _virtual method table_ (vtable)
for the concrete type.

A `dyn Pet` has no fixed size, so it always sits behind a pointer, such as a reference here or a
`Box`, which also owns it. That pointer is a _fat pointer_: one pointer to the value and one to
the vtable. On this platform pointers are 32 bits, so a `&Dog` is 4 bytes and a `&dyn Pet` is 8.
On a 64-bit desktop they would be 8 and 16:

```rust,editable
# // Original to this course.
trait Pet {}
struct Dog;
impl Pet for Dog {}

fn main() {
    println!("&Dog: {} bytes", std::mem::size_of::<&Dog>());
    println!("&dyn Pet: {} bytes", std::mem::size_of::<&dyn Pet>());
    println!("Box<dyn Pet>: {} bytes", std::mem::size_of::<Box<dyn Pet>>());
}
```
