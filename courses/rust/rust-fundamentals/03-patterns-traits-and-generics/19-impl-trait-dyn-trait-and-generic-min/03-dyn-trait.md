---
id: dyn-trait
kind: explainer
title: dyn Trait
---

With generics, the compiler knows the type of every value. With `dyn Trait`, that may stay open until
the program runs: a `&dyn Pet` refers to a value of some type that implements `Pet`. Such a value is
called a _trait object_:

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

`generic` is compiled once for `Cat` and once for `Dog`, and each version calls `talk` directly. That is
_static dispatch_. There is only one `dynamic`: it looks up `talk` while the program runs, in a table of
the methods of the value's type, called a _vtable_. That is _dynamic dispatch_. The comment also calls
it _type erasure_: inside `dynamic` nobody knows any more whether the value is a `Cat` or a `Dog`, only
that it is some `Pet`.

The compiler cannot know the size of a `dyn Pet`, because a `Dog` and a `Cat` differ. So it always sits
behind a pointer: a reference, as here, or a `Box`. A `Box` keeps its value in another place in memory,
and the value belongs to it, while a reference only borrows. `Box::new(dog)` makes one.

A pointer to a `dyn Pet` has two parts, one address for the value and one for the vtable. On this
platform pointers are 32 bits, so a `&Dog` is 4 bytes and a `&dyn Pet` is 8. On a 64-bit desktop they
would be 8 and 16.

`std::mem::size_of::<T>()` gives the number of bytes that a `T` takes. It has no argument from which
Rust could infer the type, so the call names it, between `::<` and `>`:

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
