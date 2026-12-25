`countdown` collects the numbers from `from` down to 1 into a `Vec`, only for `main` to loop over them.
But the range is already something to loop over. `(1..=from).rev()` goes over it backwards, and is an
_iterator_: a `for` loop can go over it, and its `.next()` gives one value at a time.

The type of this iterator has a long name. What counts is that it implements the trait `Iterator`,
which has an associated type called `Item`, the type of the values that come out. The bound can say
what `Item` has to be: `impl Iterator<Item = char>` is some iterator over characters.

## Task

Return the iterator itself, with the return type `impl Iterator<Item = u32>`, and no `Vec`. The
program should still print:

```text
3
2
1
liftoff
```
