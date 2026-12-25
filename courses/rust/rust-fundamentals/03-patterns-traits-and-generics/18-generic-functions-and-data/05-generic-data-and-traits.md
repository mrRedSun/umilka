---
id: generic-data-and-traits
kind: explainer
title: Generic data types and traits
---

Structs can be generic too. Here is a logger like the one from the last lesson, in upstream's
version, whose `log` takes `&self` and prints; the filter is now generic over the logger inside it.
With the last lesson's `&mut self` trait the generic filter works the same way, with `&mut self`
in its `log` too.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/generic-data.md).
#
pub trait Logger {
    /// Log a message at the given verbosity level.
    fn log(&self, verbosity: u8, message: &str);
}

struct StderrLogger;

impl Logger for StderrLogger {
    fn log(&self, verbosity: u8, message: &str) {
        eprintln!("[stderr] verbosity={verbosity}: {message}");
    }
}

struct StdoutLogger;

impl Logger for StdoutLogger {
    fn log(&self, verbosity: u8, message: &str) {
        println!("[stdout] verbosity={verbosity}: {message}");
    }
}

/// Only log messages up to the given verbosity level.
struct VerbosityFilter<L> {
    max_verbosity: u8,
    inner: L,
}

impl<L: Logger> Logger for VerbosityFilter<L> {
    fn log(&self, verbosity: u8, message: &str) {
        if verbosity <= self.max_verbosity {
            self.inner.log(verbosity, message);
        }
    }
}

fn main() {
    let err = VerbosityFilter { max_verbosity: 3, inner: StderrLogger };
    err.log(5, "FYI");
    err.log(2, "Uhoh");

    let out = VerbosityFilter { max_verbosity: 3, inner: StdoutLogger };
    out.log(5, "FYI");
    out.log(2, "Uhoh");
}
```

`L` appears twice in `impl<L: Logger> Logger for VerbosityFilter<L>`: the first declares a type
parameter for the `impl` block, and the second uses it. The block says "for any `L` that is a
`Logger`". The bound goes on the `impl`, not on the struct, as is usual in Rust. An `impl` can
also be for one type only, such as `impl VerbosityFilter<StderrLogger> { ... }`. (`pub` lets other files
of a program use the trait, and changes nothing here.)

A block with methods of the type's own, and no trait, is written in the same way:

```rust,editable
# // Original to this course.
struct Labelled<T> {
    label: String,
    value: T,
}

impl<T: std::fmt::Debug> Labelled<T> {
    fn show(&self) -> String {
        format!("{}: {:?}", self.label, self.value)
    }

    fn value(&self) -> &T {
        &self.value
    }
}

fn main() {
    let size = Labelled { label: String::from("size"), value: 42 };
    println!("{}", size.show());
    println!("{}", size.value());
}
```

`show` and `value` exist for every `Labelled<T>` whose `T` can be printed with `{:?}`. `value` returns a
reference, `&T`: with `&self` a method only borrows the `Labelled`, so it cannot give the field itself
away.

Traits can be generic as well. The standard `From<T>` trait, for instance, converts from `T`:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/generics/generic-traits.md).
#
#[derive(Debug)]
struct Foo(String);

impl From<u32> for Foo {
    fn from(from: u32) -> Foo {
        Foo(format!("Converted from integer: {from}"))
    }
}

impl From<bool> for Foo {
    fn from(from: bool) -> Foo {
        Foo(format!("Converted from bool: {from}"))
    }
}

fn main() {
    let from_int = Foo::from(123);
    let from_bool = Foo::from(true);
    dbg!(from_int);
    dbg!(from_bool);
}
```

A type can implement a generic trait several times, once for each type parameter. `Foo` has no
`From<&str>`, so `Foo::from("hello")` would not compile. A trait's type parameters are inputs that
the user chooses, while associated types are outputs that the implementation chooses.
