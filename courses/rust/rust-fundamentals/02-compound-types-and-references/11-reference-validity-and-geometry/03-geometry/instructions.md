A `for` loop over a reference to an array gives a reference to each element. When it is an exclusive
one, the loop can change the elements:

```rust,ignore
# // Original to this course.
fn add_ten(numbers: &mut [i32; 3]) {
    for number in numbers {
        *number += 10;
    }
}
```

Over a shared reference, `&[i32; 3]`, the loop can only read them. In arithmetic, such as
`number * number`, references work like the numbers they refer to.

## Task

Write two functions for 3-dimensional geometry, representing a point as `[f64; 3]`. Choosing their
parameters is up to you.

- `magnitude` returns the magnitude of a vector: the square root of the sum of the squares of its
  coordinates. `v.sqrt()` is the square root of `v`.
- `normalize` changes a vector so that its magnitude is 1, without changing its direction: it
  divides every coordinate by the magnitude.

Use the `main` in the starter to test your work. Its calls show how the checks call your
functions, too.

Floating-point results are rarely exact, so the checks accept answers within a tiny tolerance of
the expected value.
