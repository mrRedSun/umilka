Write a generic function `min`, which returns the smaller of two values, using the
[`Ord`](https://doc.rust-lang.org/stable/std/cmp/trait.Ord.html) trait. Types with a total order,
such as integers, characters and strings, implement it.

`a.cmp(&b)` gives an [`Ordering`](https://doc.rust-lang.org/stable/std/cmp/enum.Ordering.html):
`Ordering::Less`, `Ordering::Equal` or `Ordering::Greater`. Write `use std::cmp::Ordering;` at the
top to use the short names.

Press **Run** to see what `main` prints, and **Check** to test `min`. Some checks are hidden.
