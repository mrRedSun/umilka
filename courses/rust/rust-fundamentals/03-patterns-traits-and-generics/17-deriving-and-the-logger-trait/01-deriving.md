---
id: deriving
kind: explainer
title: Deriving
---

Some traits can be implemented for your types automatically:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/deriving.md).
#
#[derive(Debug, Clone, Default)]
struct Player {
    name: String,
    strength: u8,
    hit_points: u8,
}

fn main() {
    let p1 = Player::default(); // Default trait adds `default` constructor.
    let mut p2 = p1.clone(); // Clone trait adds `clone` method.
    p2.name = String::from("EldurScrollz");
    // Debug trait adds support for printing with `{:?}`.
    println!("{p1:?} vs. {p2:?}");
}
```

`#[derive(...)]` writes the code for traits whose implementation is the same boilerplate for most
types. Among the standard ones: `Debug` for `{:?}`, `Clone` for `.clone()`, `Default` for a value
with every field at its default, and `PartialEq` for `==` and `!=`, which `assert_eq!` needs as
well. Deriving works only when every field implements the trait too.

:::details{summary="More to explore"}
Deriving is done with macros. Crates provide derive macros of their own; `serde`, for one, derives
serialization with `#[derive(Serialize)]`. Crates are not available on this platform.

Written by hand, `Clone` for `Player` would repeat itself for every field:

```rust,ignore
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/methods-and-traits/deriving.md).
#
impl Clone for Player {
    fn clone(&self) -> Self {
        Player {
            name: self.name.clone(),
            strength: self.strength.clone(),
            hit_points: self.hit_points.clone(),
        }
    }
}
```
:::
