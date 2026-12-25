Arrays can contain other arrays:

```rust,ignore
# // Copyright 2023 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/tuples-and-arrays/exercise.md).
#
let array = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
```

What is the type of this variable?

## Task

Use an array like this one to write a function `transpose`, which transposes a matrix: it turns
rows into columns.

```text
transpose  [1 2 3]  is  [1 4 7]
           [4 5 6]      [2 5 8]
           [7 8 9]      [3 6 9]
```

The function only works on 3×3 matrices. Replace the `todo!`, press **Run** to see what `main`
prints, and **Check** to test `transpose`. Some checks are hidden.
