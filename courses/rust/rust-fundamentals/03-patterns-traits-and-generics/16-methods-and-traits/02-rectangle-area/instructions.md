Add two methods to `Rectangle`, in an `impl` block:

- `area`, which returns the width times the height,
- `is_square`, which returns whether the width and the height are equal.

Neither changes the rectangle, so they take `&self`. The program should then print:

```text
area: 15, square: false
```
