---
id: array-iteration
kind: explainer
title: Array iteration
---

The `for` statement goes over the elements of an array, though not of a tuple:

```rust,editable
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/iteration.md).
#
fn main() {
    let primes = [2, 3, 5, 7, 11, 13, 17, 19];
    for prime in primes {
        for i in 2..prime {
            assert_ne!(prime % i, 0);
        }
    }
}
```

The program prints nothing: it only checks that no number in `primes` divides by a smaller one.
`assert_ne!` panics when its two values are equal. Its relatives are `assert_eq!`, which panics
when they differ, and `assert!`, which panics when a condition is false. All three are checked in
every build. Change one of the primes to 9 and press **Run** to see one fail.

:::details{summary="More to explore"}
`for` works on arrays through the `IntoIterator` trait, which a later module explains.
`debug_assert!` and its relatives are checked only in debug builds, and compile to nothing in a
release build.
:::
