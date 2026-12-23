---
id: arrays
kind: explainer
title: Arrays
---

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/arrays.md).
#
fn main() {
    let mut a: [i8; 5] = [5, 4, 3, 2, 1];
    a[2] = 0;
    println!("a: {a:?}");
}
```

A value of the array type `[T; N]` holds `N` elements of the same type `T`, where `N` is known
at compile time. The length is part of the type, so `[u8; 3]` and `[u8; 4]` are two different
types. An array of many equal elements has a shorthand: `[0; 1024]` is 1024 zeros.

Arrays are plain values with a fixed size, so they live on the stack, not on the heap as in many
garbage-collected languages. Elements can be neither added nor removed.

`println!` prints an array only with `{:?}`, its debug output. Integers and strings also have a
default output, `{}`, but arrays do not. `{a:#?}` prints the same thing spread over lines, which
is easier to read for large values.

Every index is checked. When the compiler can see that an index is out of bounds, the program
does not compile:

```rust,editable,compile_fail
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/arrays.md).
#
fn main() {
    let mut a: [i8; 5] = [5, 4, 3, 2, 1];
    a[6] = 0;
    println!("a: {a:?}");
}
```

When it cannot see that, the check happens at run time, and the program panics:

```rust,editable,should_panic
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/arrays.md).
#
fn get_index() -> usize {
    6
}

fn main() {
    let mut a: [i8; 5] = [5, 4, 3, 2, 1];
    a[get_index()] = 0;
    println!("a: {a:?}");
}
```

The panic message under **Error output (stderr)** says both the length and the index.
