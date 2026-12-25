---
id: enums
kind: explainer
title: Enums
---

An _enum_ is a type whose values are one of a few kinds, called _variants_, which you list:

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
three variants, and two of them carry data. Like a struct, a variant can have no fields, unnamed fields
or named fields. There can be several unnamed ones: a variant `Jump(Direction, u32)` would carry a
direction and a number. And as `Run` shows, what a variant carries can be an enum again. Such a value is
made from the inside out: `PlayerMove::Run(Direction::Left)`.

`#[derive(Debug)]` above a type lets `{:?}` print its values. It prints the variant with what it
carries, and leaves out the name of the enum: here, `Run(Left)`.

`match` chooses by variant, as it chose by number in the first module:
`match direction { Direction::Left => ..., Direction::Right => ... }`.
