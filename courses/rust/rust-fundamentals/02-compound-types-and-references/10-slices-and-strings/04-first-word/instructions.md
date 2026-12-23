`first_word` returns the first word of `text`: everything before its first space, or all of `text`
when there is no space.

`text.find(' ')` gives the position of the first space as `Some(position)`, or `None` when there
is none. The `match` is already there; replace both `todo!`s. The program should print:

```text
first word: Hello
```
