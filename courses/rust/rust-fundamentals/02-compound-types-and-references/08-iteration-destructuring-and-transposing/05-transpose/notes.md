- **Array types.** `[[i32; 3]; 3]` is an array of 3 elements, each an array of 3 `i32`s: the usual
  way to write a two-dimensional array in Rust.
- **Initialization.** `result` starts as zeros, `[[0; 3]; 3]`, before it is filled. Rust requires
  every variable to have a value before it is used; safe Rust has no uninitialized memory.
- **Copy semantics.** Arrays of `Copy` types such as `i32` are `Copy` themselves. Passing
  `matrix` to the function copies it, and `result` is a new, separate array.
- **Iteration.** `for` loops over the ranges `0..3` go over the indexes. Rust also has iterators,
  which come later, but indexing is the plainest way to transpose.

:::details{summary="More to explore"}
`[i32; 3]` and `[i32; 4]` are different types: the length is part of the type.

If `transpose` took `mut matrix` and changed it before returning it, it would work too, and
return a changed copy. The `matrix` in `main` would stay as it was.
:::
