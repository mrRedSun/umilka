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

`#[derive(...)]` writes the code for traits whose implementation looks the same for most types. Among
the standard ones:

- `Debug` is for `{:?}`.
- `Clone` is for `.clone()`, which makes a second value, equal to the first and separate from it.
- `Default` is for `Player::default()`, a value to begin with. Numbers are 0 in it, a `bool` is `false`,
  and a `String` is empty.
- `PartialEq` is for `==` and `!=`, and `assert_eq!` needs it as well.

Deriving works only when every field implements the trait too.

:::details{summary="More to explore"}
Deriving is done with macros, and libraries can bring derive macros of their own. In Rust a library is
called a _crate_. Crates are not available on this platform.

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
