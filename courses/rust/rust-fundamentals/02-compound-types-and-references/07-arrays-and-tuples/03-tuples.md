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

A tuple puts values together that can have different types. Write the values in round brackets, with
commas between them, and the type in the same way: `(7, true)` is an `(i8, bool)`. Like an array, a
tuple has a fixed length. Its fields are read with a period and their position, which starts at 0:
`t.0`, `t.1`.

The empty tuple `()` is the unit type, which you have already seen: it means "no value", like
`void` in other languages.

A `for` loop works only on what can be iterated over, such as an array. A tuple cannot, even when
all its elements have the same type.
