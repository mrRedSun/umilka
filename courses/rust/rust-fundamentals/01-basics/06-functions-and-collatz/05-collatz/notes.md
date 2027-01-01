This solution shows a few Rust features:

- **`mut` parameters.** `n` is declared as `mut n`, which makes the local variable `n` mutable
  inside the function. It does not change the caller's value: integers are copied when they are
  passed.
- **`if` expressions.** The `if` gives a value, which is assigned to `n` directly. That is
  shorter than writing `n = ...` in each branch.
- **The last expression is returned.** The function ends with `len`, without `;`.

:::note
The sequence is defined only for `n` greater than 0, but `collatz_length` takes an `i32`. A
sturdier version would take a `u32`, or return an `Option` or a `Result` to refuse 0 and negative
numbers; both come later in the course. And like `fib`, it can overflow when the numbers grow too
large.
:::
