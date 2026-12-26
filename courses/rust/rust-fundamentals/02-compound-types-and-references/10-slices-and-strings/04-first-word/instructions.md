`text.find(' ')` looks for the first space in `text`. There may be none, so what it gives is one of two
things: `Some(position)`, with the place of the space, or `None`. A `match` tells them apart. This one
looks for a question mark:

```rust,ignore
# // Original to this course.
match text.find('?') {
    Some(at) => println!("a question mark at {at}"),
    None => println!("this is no question"),
}
```

The name in `Some(at)` is a new variable, which holds the position in that arm. The position counts
bytes, as the ranges of a slice do.

## Task

`first_word` returns the first word of `text`: everything before its first space, or all of `text`
when there is no space.

The `match` is already there; replace both `todo!`s. The program should print:

```text
first word: Hello
```
