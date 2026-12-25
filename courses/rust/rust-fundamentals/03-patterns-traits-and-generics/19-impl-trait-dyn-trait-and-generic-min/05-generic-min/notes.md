`Ord` is the trait for types with a total order, where any two values compare as less, equal or
greater. Its `cmp` method returns an `Ordering`, and the `match` covers all three variants, two of
them in one arm with `|`.

The standard library already has this function, as `std::cmp::min`, and `Ord` gives every such
type a `min` method too: `0.min(10)`.
