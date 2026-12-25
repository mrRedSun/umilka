---
id: tuples
kind: explainer
title: Tuples
---

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/tuples.md).
#
fn main() {
    let t: (i8, bool) = (7, true);
    dbg!(t.0);
    dbg!(t.1);
}
```

A tuple groups values of different types into one compound value. Like an array it has a fixed
length: its number of elements and their types are fixed at compile time. Its fields are read
with a period and their position: `t.0`, `t.1`.

The empty tuple `()` is the unit type, which you have already seen: it means "no value", like
`void` in other languages.

A `for` loop works only on what can be iterated over, such as an array. A tuple cannot, even when
all its elements have the same type.
