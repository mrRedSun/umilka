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

Over a shared reference, `&[i32; 3]`, the loop can only read them. In arithmetic, a shared reference
works like the number it refers to, so `number * number` is right. An exclusive one needs its `*` there
too: `*number = *number - 1`.

## Task

Write two functions for 3-dimensional geometry, representing a point as `[f64; 3]`. The calls in
`main` show what each of them is given; you write the rest of the signatures.

- `magnitude` returns the magnitude of a vector: the square root of the sum of the squares of its
  coordinates. `v.sqrt()` is the square root of `v`.
- `normalize` changes a vector so that its magnitude is 1, without changing its direction: it
  divides every coordinate by the magnitude.

Use `main` to test your work. The checks call your functions in the same way.

Floating-point results are rarely exact, so the checks accept answers within a tiny tolerance of
the expected value.
