---
id: patterns-and-match
kind: explainer
title: Patterns and match
---

Lesson 8 used patterns to take a tuple apart. They can do more than that:

```rust,editable
# // Copyright 2025 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/infallible.md).
#
fn takes_tuple(tuple: (char, i32, bool)) {
    let a = tuple.0;
    let b = tuple.1;
    let c = tuple.2;

    // This does the same thing as above.
    let (a, b, c) = tuple;

    // Ignore the first element, only bind the second and third.
    let (_, b, c) = tuple;

    // Ignore everything but the last element.
    let (.., c) = tuple;
}

fn main() {
    takes_tuple(('a', 777, true));
}
```

All of these patterns are irrefutable: they always match. A variable name matches anything and
gives it a name, `_` matches anything and throws it away, and `..` skips several values at once,
as in `let (first, .., last) = tuple;`. Patterns know their type: add an element to the tuple and
the compiler points out every pattern that no longer fits.

`match` checks a value against patterns that need not always match. They can be single values, but also
much more:

```rust,editable
# // Copyright 2024 Google LLC
# // SPDX-License-Identifier: Apache-2.0
# // Unmodified from Comprehensive Rust (src/pattern-matching/match.md).
#
#[rustfmt::skip]
fn main() {
    let input = 'x';
    match input {
        'q'                       => println!("Quitting"),
        'a' | 's' | 'w' | 'd'     => println!("Moving around"),
        '0'..='9'                 => println!("Number input"),
        key if key.is_lowercase() => println!("Lowercase: {key}"),
        _                         => println!("Something else"),
    }
}
```

`|` means "or", and `'0'..='9'` is an inclusive range. A variable in a pattern, `key` here, gives
the matched value a name for that arm. `if key.is_lowercase()` is a _match guard_: the arm matches
only if the condition is true, and otherwise the next arms are tried. That is different from an
`if` after the `=>`, which runs only once its arm has been chosen. (`#[rustfmt::skip]` tells the tool
that formats Rust code to leave these columns as they are.)

:::warning
A variable name in a pattern always makes a new variable. It never compares with a variable of
the same name outside the `match`. To compare with a value, use a literal, a `const`, or a guard.
:::
