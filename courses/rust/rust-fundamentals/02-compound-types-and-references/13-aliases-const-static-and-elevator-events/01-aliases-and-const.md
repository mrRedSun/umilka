---
id: aliases-and-const
kind: explainer
title: Type aliases and const
---

A type alias creates a name for another type. The two can be used interchangeably:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/user-defined-types/aliases.md): a hidden empty `main`, which
# // mdbook adds by itself.
#
enum CarryableConcreteItem {
    Left,
    Right,
}

type Item = CarryableConcreteItem;

// Aliases are more useful with long, complex types:
use std::cell::RefCell;
use std::sync::{Arc, RwLock};
type PlayerInventory = RwLock<Vec<Arc<RefCell<Item>>>>;
#
# fn main() {}
```

An alias is not a new type, so a newtype is often the better choice: prefer
`struct InventoryCount(usize)` to `type InventoryCount = usize`. C programmers will recognize
`typedef`.

Constants are evaluated at compile time, and their values are
[inlined](https://rust-lang.github.io/rfcs/0246-const-vs-static.html) wherever they are used:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/const.md).
#
const DIGEST_SIZE: usize = 3;
const FILL_VALUE: u8 = calculate_fill_value();

const fn calculate_fill_value() -> u8 {
    if DIGEST_SIZE < 10 { 42 } else { 13 }
}

fn compute_digest(text: &str) -> [u8; DIGEST_SIZE] {
    let mut digest = [FILL_VALUE; DIGEST_SIZE];
    for (idx, &b) in text.as_bytes().iter().enumerate() {
        digest[idx % DIGEST_SIZE] = digest[idx % DIGEST_SIZE].wrapping_add(b);
    }
    digest
}

fn main() {
    let digest = compute_digest("Hello");
    println!("digest: {digest:?}");
}
```

The loop in `compute_digest` uses iterators, which come later; what matters here are the two
constants. A `const` has a type and an upper-case name, and can be used anywhere a value of its
type can, even as an array length. Only functions marked `const fn` can be called to compute a
`const`, though they can be called at run time too. `const` is much like `constexpr` in C++.
