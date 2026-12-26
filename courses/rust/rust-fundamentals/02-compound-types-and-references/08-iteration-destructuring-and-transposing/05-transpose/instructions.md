Arrays can contain other arrays:

```rust,ignore
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/exercise.md).
#
let array = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
```

Its type is `[[i32; 3]; 3]`. Read it from the inside: a row is an `[i32; 3]`, and there are 3 rows. The
shorthand for equal elements works in the same way, so `[[0; 4]; 2]` is 2 rows of 4 zeros. When such
an array is `mut`, its numbers can be changed one by one: `grid[1][0] = 7` changes the first number of
the second row.

In the text of a `println!`, `\n` begins a new line.

## Task

Write a function `transpose`, which transposes a matrix: it turns rows into columns.

```text
transpose  [1 2 3]  is  [1 4 7]
           [4 5 6]      [2 5 8]
           [7 8 9]      [3 6 9]
```

The function only works on 3×3 matrices. Replace the `todo!`, press **Run** to see what `main`
prints, and **Check** to test `transpose`. Some checks are hidden.
