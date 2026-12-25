[`Ord`](https://doc.rust-lang.org/stable/std/cmp/trait.Ord.html) is the trait of types whose values can
always be put in order. Integers and characters have it, and so do strings, which are ordered as in a
dictionary.

Its method `cmp` compares two values. `a.cmp(&b)` gives an
[`Ordering`](https://doc.rust-lang.org/stable/std/cmp/enum.Ordering.html), an enum with three variants:
`Ordering::Less` when `a` comes before `b`, `Ordering::Greater` when it comes after `b`, and
`Ordering::Equal` when they are the same.

## Task

Write a generic function `min`, which returns the smaller of two values, for every type that implements
`Ord`. Write `use std::cmp::Ordering;` at the top to use the short names.

Press **Run** to see what `main` prints, and **Check** to test `min`. Some checks are hidden.
