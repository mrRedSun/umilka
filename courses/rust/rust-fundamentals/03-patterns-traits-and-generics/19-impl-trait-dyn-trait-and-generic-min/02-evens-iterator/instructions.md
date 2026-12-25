`evens_below` collects the even numbers from 0 up to, not including, `limit` into a `Vec`, only for
`main` to loop over them. `(0..limit).step_by(2)` is already an iterator over those numbers:
something a `for` loop can go over, and whose `.next()` gives one number at a time. Its type has
a long name, though.

## Task

Return the iterator itself, with the return type `impl Iterator<Item = u32>`, and no `Vec`. The
program should still print:

```text
0
2
4
6
done
```
