A `Vec` holds values of one type, so squares and rectangles cannot share a `Vec<Square>`. They can
share a `Vec<Box<dyn Shape>>`: every element is a box with some `Shape` inside. `main` already
builds one with `vec![...]`, a macro that makes a `Vec` from its elements.

Write `total_area`, which takes a slice of such boxes and adds up their areas. The program should
print:

```text
total: 16
```
