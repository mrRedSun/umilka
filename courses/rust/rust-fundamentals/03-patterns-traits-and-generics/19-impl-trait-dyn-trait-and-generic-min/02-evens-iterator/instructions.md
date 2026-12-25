`evens_below` collects the even numbers from 0 up to, not including, `limit` into a `Vec`, only for
`main` to loop over them. A range can give them without a `Vec`. `step_by` makes it take larger steps:
`(5..50).step_by(10)` goes over 5, 15, 25, 35 and 45. That is an _iterator_: a `for` loop can go over it,
and its `.next()` gives one value at a time.

The type of this iterator has a long name. What counts is that it implements the trait `Iterator`,
which has an associated type called `Item`, the type of the values that come out. The bound can say
what `Item` has to be: `impl Iterator<Item = char>` is some iterator over characters.

## Task

Let `evens_below` return an iterator over the same numbers, still as `u32`, and use no `Vec`. The program
should still print:

```text
0
2
4
6
done
```
