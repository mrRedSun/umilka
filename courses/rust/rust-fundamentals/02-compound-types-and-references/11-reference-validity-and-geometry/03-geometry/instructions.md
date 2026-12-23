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
