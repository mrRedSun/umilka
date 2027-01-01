`twice` does not compile: it clones its argument and prints it with `{:?}`, but says nothing about
what `T` can do. Add the bounds it needs, and nothing else, so that the program prints:

```text
7 and 7
"hi" and "hi"
```

The trait behind `{:?}` is `std::fmt::Debug`.
