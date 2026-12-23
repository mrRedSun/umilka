---
id: labels
kind: explainer
title: Labels
---

Both `continue` and `break` can take a label, to leave or continue an outer loop from inside an
inner one:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/control-flow-basics/break-continue/labels.md).
#
fn main() {
    let s = [[5, 6, 7], [8, 9, 10], [21, 15, 32]];
    let mut elements_searched = 0;
    let target_value = 10;
    'outer: for i in 0..=2 {
        for j in 0..=2 {
            elements_searched += 1;
            if s[i][j] == target_value {
                break 'outer;
            }
        }
    }
    dbg!(elements_searched);
}
```

A label starts with `'` and goes before the loop, followed by `:`. `s` is an array of three rows,
and `s[i][j]` is the number in row `i` and column `j`; arrays have a lesson of their own in the
next module.

A label works on a plain block too: `break 'label;` inside a block labelled `'label:` skips the
rest of that block.
