This program does not compile. It tries to count visits in a `static`, and a `static` cannot change.

Keep the count in a variable in `main` instead, and give `visit` an exclusive reference to it, so
that `visit(&mut visits)` adds one. Remove the `static`. The program should print:

```text
visits: 2
```
