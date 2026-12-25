The first example in the last step printed a word for a number with `match`. Here that `match`
moves into a function: `word` returns the word, and `main` prints it.

## Task

Complete `word` so that the program prints:

```text
one
ten
one hundred
something else
```

`&'static str` is the type of a string written in the program, such as `"ten"`. A later module
explains what it means; here you only return such strings.
