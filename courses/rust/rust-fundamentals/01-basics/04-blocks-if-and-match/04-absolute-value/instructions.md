The body of a function is a block, so the value of its last expression is what the function returns.
These two functions do the same:

```rust,ignore
fn double(x: i32) -> i32 {
    return x * 2;
}

fn twice(x: i32) -> i32 {
    x * 2
}
```

The second one has no `return`, and no `;` at the end of its last line. With a `;`, the value of the
block would be `()`.

## Task

Complete `abs` so that it returns the absolute value of `x`: `x` itself when it is zero or more,
and `-x` when it is negative. Write the body as one `if` expression, with no `return`.
