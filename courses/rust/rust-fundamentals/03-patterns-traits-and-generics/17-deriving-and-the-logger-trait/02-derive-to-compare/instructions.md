`main` prints a `Point` with `{:?}`, and compares two points with `==`. Neither compiles yet: `Point`
implements no traits. Derive the two traits it needs, so that the program prints:

```text
Point { x: 1, y: 2 }
same: true
```

The checks compare points with `assert_eq!`, so they need the same two traits.
