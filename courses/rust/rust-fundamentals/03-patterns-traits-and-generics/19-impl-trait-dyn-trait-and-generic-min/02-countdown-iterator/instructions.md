`countdown` collects the numbers from `from` down to 1 into a `Vec`, only for `main` to loop over
them. `(1..=from).rev()` is already an iterator over those numbers: something a `for` loop can go
over, and whose `.next()` gives one number at a time. Its type has a long name, though.

Return the iterator itself, with the return type `impl Iterator<Item = u32>`, and no `Vec`. The
program should still print:

```text
3
2
1
liftoff
```
