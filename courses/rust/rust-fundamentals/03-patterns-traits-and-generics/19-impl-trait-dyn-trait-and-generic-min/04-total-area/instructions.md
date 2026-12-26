A `Vec` holds values of one type, so squares and rectangles cannot share a `Vec<Square>`. They can
share a `Vec<Box<dyn Shape>>`: every element is a box with some `Shape` inside. `main` already
builds one with `vec![...]`, a macro that makes a `Vec` from its elements.

You call a method of what is in a box as if the box were not there: when `pet` is a `Box<dyn Pet>`,
`pet.talk()` works. And where a slice is expected, a reference to a `Vec` will do, just as a reference
to an array does.

## Task

Write `total_area`, which takes a slice of such boxes and adds up their areas. The program should
print:

```text
total: 16
```
