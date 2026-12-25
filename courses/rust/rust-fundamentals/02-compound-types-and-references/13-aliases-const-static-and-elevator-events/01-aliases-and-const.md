---
id: aliases-and-const
kind: explainer
title: Type aliases and const
---

A _type alias_ is a second name for a type. The two mean the same:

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

The line with `PlayerInventory` gives a short name to a type that is put together from several others.
Those come much later; here it matters only that one name can stand for all of it. The lines with
`use` let the program write the short names of things from the standard library.

An alias is not a new type, so a newtype is often the better choice: prefer
`struct InventoryCount(usize)` to `type InventoryCount = usize`.

A _constant_ is a value with a name. The compiler works the value out, and puts it wherever the name
stands:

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

The loop in `compute_digest` uses things that come later; what matters here are the two constants. A
`const` always has its type written out, and by custom its name is in capital letters. It usually stands
outside the functions, as here, so that all of them can use it. It can be used anywhere a value of its
type can, even as an array length.

The value has to be known before the program runs. It can be worked out by a function, if that function
is marked `const fn`.
