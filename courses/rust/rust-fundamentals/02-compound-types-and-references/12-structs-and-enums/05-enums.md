---
id: enums
kind: explainer
title: Enums
---

The `enum` keyword makes a type with a few different variants:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/enums.md).
#
#[derive(Debug)]
enum Direction {
    Left,
    Right,
}

#[derive(Debug)]
enum PlayerMove {
    Pass,                        // Simple variant
    Run(Direction),              // Tuple variant
    Teleport { x: u32, y: u32 }, // Struct variant
}

fn main() {
    let dir = Direction::Left;
    let player_move: PlayerMove = PlayerMove::Run(dir);
    println!("On this turn: {player_move:?}");
}
```

`Direction` is a type with two values, `Direction::Left` and `Direction::Right`. `PlayerMove` has
three variants, and two of them carry data. Along with that data, Rust stores which variant a
value is, so that it can tell at run time. `#[derive(Debug)]` lets `{:?}` print a value.

Like structs, a variant can have no fields, unnamed fields or named fields. Several separate
structs could hold the same data, but they would not be one type, as the variants of an enum are.

`match` chooses by variant, as it chose by number in the first module:
`match direction { Direction::Left => ..., Direction::Right => ... }`.
