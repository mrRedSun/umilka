`Pair<T>` holds two values of the same type. Give it a method `larger`, which returns a reference to
the larger of the two, or to `first` when they are equal. Comparing needs `PartialOrd`, the trait
behind `<` and `>`, so write the method in an `impl` block with that bound.

The program should print:

```text
9 z
```
