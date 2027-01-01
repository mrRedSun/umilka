`Per` divides a quantity by a time, and leaves the type of the result to each implementation. Implement
it for `Meters`, with `MetersPerSecond` as its `Output`, so that the program prints:

```text
5 m/s
```

Divide the numbers as integers. In `main`, `let MetersPerSecond(speed) = ...` is a pattern, as it is for
a tuple: it takes the number out of the newtype.
