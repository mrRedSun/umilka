This is `hex_or_die_trying` from the last step, with its last step missing. Write that step with
`let else`: take the digit out of `first_byte_char.to_digit(16)`, or return
`Err(String::from("not a hex digit"))`. Then rewrite the first two steps with `let else` too.

The program should print:

```text
result: Ok(15)
result: Err("not a hex digit")
```
