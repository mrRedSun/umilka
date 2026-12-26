---
id: tuple-structs
kind: explainer
title: Tuple structs
---

When the names of the fields do not matter, a tuple struct will do:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/tuple-structs.md).
#
struct Point(i32, i32);

fn main() {
    let p = Point(17, 23);
    println!("({}, {})", p.0, p.1);
}
```

It is often a wrapper around a single field, called a _newtype_:

```rust,editable,compile_fail=E0308
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/user-defined-types/tuple-structs.md).
#
struct PoundsOfForce(f64);
struct Newtons(f64);

fn compute_thruster_force() -> PoundsOfForce {
    todo!("Ask a rocket scientist at NASA")
}

fn set_thruster_force(force: Newtons) {
    // ...
}

fn main() {
    let force = compute_thruster_force();
    set_thruster_force(force);
}
```

A newtype carries extra meaning about a plain value: the unit it is measured in, as with
`Newtons`, or that it was checked once, such as `PhoneNumber(String)`. Rust does not convert
between types by itself, so a `PoundsOfForce` cannot be passed where `Newtons` is expected. To
work with the number inside, use its field, `force.0`.

A struct can also have no fields at all: `struct Marker;`. It has only one value, which is written
`Marker` too.

:::details{summary="More to explore"}
The example recalls the
[Mars Climate Orbiter](https://en.wikipedia.org/wiki/Mars_Climate_Orbiter), which was lost
because one program gave pound-force seconds where another expected newton-seconds.
:::
