---
id: let-else
kind: explainer
title: let else
---

A common case is to take a value out of a pattern, and return from the function when it does not
match. [`let else`](https://doc.rust-lang.org/rust-by-example/flow_control/let_else.html) does
exactly that. Its `else` block must not go on to the code after it: it has to `return`, `break` or
panic.

Here is a function written with `if let` and `else`. Each step takes a value out, or returns an
error:

```rust,editable
# // Copyright 2025 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/let-control-flow/let-else.md).
#
fn hex_or_die_trying(maybe_string: Option<String>) -> Result<u32, String> {
    let s = if let Some(s) = maybe_string {
        s
    } else {
        return Err(String::from("got None"));
    };

    let first_byte_char = if let Some(first) = s.chars().next() {
        first
    } else {
        return Err(String::from("got empty string"));
    };

    let digit = if let Some(digit) = first_byte_char.to_digit(16) {
        digit
    } else {
        return Err(String::from("not a hex digit"));
    };

    Ok(digit)
}

fn main() {
    println!("result: {:?}", hex_or_die_trying(Some(String::from("foo"))));
}
```

`s.chars()` goes over the characters of `s`, and `.next()` gives the next one, which is the first here:
`Some(first)`, or `None` when `s` is empty. `to_digit(16)` reads a character as a digit in base 16,
which is called hexadecimal, or hex. In it, the letters `a` to `f` are the digits for 10 to 15. For any
other character it gives `None`.

With `let else`, the first step becomes:

```rust,ignore
# // Copyright 2025 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Modified from Comprehensive Rust (src/pattern-matching/let-control-flow/let-else.md): the first
# // step of the rewritten version.
#
let Some(s) = maybe_string else {
    return Err(String::from("got None"));
};
```

The pattern is on the left, the value on the right, and the variables of the pattern, `s` here,
can be used after the statement. Any pattern will do, such as `let Ok(number) = result else { ... };`
for a `Result`. This early return is common in error handling, which a later
module covers.
