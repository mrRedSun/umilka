The Fibonacci sequence begins with `[0, 1]`. For `n > 1`, the next number is the sum of the
previous two. Counting starts at 0, so `fib(0)` is 0, `fib(1)` is 1, `fib(2)` is 1 and `fib(3)` is 2.

Two things in the program are new. `if n < 2 { ... } else { ... }` runs the first block when `n` is
less than 2, and the second block when it is not. `todo!` is a macro for code that is still to be
written: the program compiles, and panics when it gets there.

A function can call itself, which is called _recursion_. Here is one for cells that double every hour,
beginning with one cell:

```rust,ignore
# // Original to this course.
fn cells(hours: u32) -> u32 {
    if hours < 1 {
        return 1;
    } else {
        return 2 * cells(hours - 1);
    }
}
```

`cells(3)` is twice `cells(2)`, which is twice `cells(1)`, and so on. Each call asks for a smaller
number, until `cells(0)` gives 1 without another call.

## Task

Write a function `fib(n)` that calculates the nth Fibonacci number. Replace both
`todo!("Implement this")` placeholders.

Press **Run** to see what `main` prints, and **Check** to test your `fib`. Some checks are
hidden: they try values you have not seen.

Keep the `u32` types: they are wide enough for every value the checks try.
