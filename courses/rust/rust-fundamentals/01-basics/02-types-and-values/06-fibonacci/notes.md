We use `return` here to return values from the function. Later in the course you will see
that the last expression in a block is returned automatically, so the `return` keyword can
be left out.

The `if` condition `n < 2` does not need parentheses, which is standard Rust style.

:::tip
This recursive version calls `fib` an exponential number of times. Try an iterative version
that keeps the previous two numbers in two variables, then press **Check** again: the same
checks still apply.
:::
