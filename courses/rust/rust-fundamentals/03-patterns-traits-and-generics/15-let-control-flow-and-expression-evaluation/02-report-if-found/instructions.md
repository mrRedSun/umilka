`report` prints where a letter was found, and also says so when it was not. Only finds matter here:
rewrite the `match` as an `if let`, with no `else`, so that nothing is printed for `None`. The
program should then print only:

```text
found at 2
```
