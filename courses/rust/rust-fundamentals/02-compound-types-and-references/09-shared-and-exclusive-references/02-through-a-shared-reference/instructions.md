This program does not compile. Press **Run** and read the error: it tries to change `letter`
through `r`, a shared reference.

Fix it so that it prints:

```text
before: A
after: B
```

Keep `r` and the first `println!`.
