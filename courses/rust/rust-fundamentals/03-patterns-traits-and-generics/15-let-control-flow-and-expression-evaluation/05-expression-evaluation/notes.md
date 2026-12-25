This solution takes the numbers out of the two results with `?`: `eval(*left)?` gives the number
when the result is `Ok`, and returns the `Err` from `eval` at once when it is not. It is short for
a `match` with `Err(e) => return Err(e)`, and the error handling module covers it.

`eval` calls itself for each side, so the tree is evaluated from its leaves up. Each `Box` is
unboxed with `*` and evaluated where it stands.
