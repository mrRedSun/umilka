`Bounds<T>` holds the lowest and the highest value of a range, both of the same type. Give it a
method `contains`, which returns whether a value lies between them, both ends included.
Comparing needs `PartialOrd`, the trait behind `<=` and `>=`, so write the method in an `impl`
block with that trait as the bound. The calls in `main` show what `contains` is given.

The program should print:

```text
true false
```
