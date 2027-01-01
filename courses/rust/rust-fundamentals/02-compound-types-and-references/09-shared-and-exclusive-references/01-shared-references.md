---
id: shared-references
kind: explainer
title: Shared references
---

A reference gives access to a value that belongs to another variable. Making one is called _borrowing_
the value. A _shared_ reference is read-only: the value cannot change through it.

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/references/shared.md).
#
fn main() {
    let a = 'A';
    let b = 'B';

    let mut r: &char = &a;
    dbg!(r);

    r = &b;
    dbg!(r);
}
```

`&a` makes a reference to `a`, and its type is that of the value with `&` in front: `&char`. `*` goes
the other way: `*r` is the value that `r` refers to. `dbg!` and `println!` need no `*`, and print the
value. Here `r` is mutable so that it can refer to something else: `r = &b` points `r` at `b`, and
changes neither `a` nor `b`.

A value is borrowed from the line that makes the reference to the last line that uses it. All that time
it cannot change, not even through its own variable, so this program does not compile:

```rust,editable,compile_fail=E0506
# // Original to this course.
fn main() {
    let mut lives = 3;
    let shown = &lives;
    lives = 2;
    println!("shown: {shown}");
    println!("lives: {lives}");
}
```

`shown` is used after `lives` changes. Move the line `lives = 2;` below the first `println!`, and press
**Run** again: `shown` is not used any more then, so `lives` is free to change.

A reference holds only the address of its value, a _pointer_, so it is small even when the value is
large. And it always refers to a value: Rust has no `null`, the reference to nothing of some other
languages.
