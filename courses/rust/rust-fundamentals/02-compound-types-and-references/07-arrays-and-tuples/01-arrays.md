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

The type `[i8; 5]` is an array of five `i8`s: first the type of all the elements, then how many there
are. The length is part of the type, so `[u8; 3]` and `[u8; 4]` are two different types, and elements
can be neither added nor removed. An array of many equal elements has a shorthand: `[0; 1024]` is 1024
zeros.

`a[2]` is the element at index 2. Indexes start at 0, so it is the third one. An index has the type
`usize`, so a parameter that is used as one has to be a `usize` too.

`println!` cannot print an array with `{}`. It needs `{:?}`, the _debug output_, which shows a value to
programmers. With a variable inside it is `{a:?}`. `{a:#?}` prints the same thing spread over lines,
which is easier to read for large values.

An index past the last element is _out of bounds_, and Rust checks every index. When the compiler can
see that an index is out of bounds, the program does not compile:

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
