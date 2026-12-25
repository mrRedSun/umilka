The `fizzbuzz` in the last step returned a `u32` and was left as `todo!()`. This one returns a
`String`, so that it can give a word or a number.

## Task

Complete `fizzbuzz`. For a number `n`, it returns:

- `"FizzBuzz"` when `n` is a multiple of both 3 and 5,
- `"Fizz"` when it is a multiple of 3,
- `"Buzz"` when it is a multiple of 5,
- and the number itself otherwise, such as `"7"`.

`format!("Fizz")` and `format!("{n}")` both give a `String`. `n % 3 == 0` is true when `n` is a
multiple of 3. To ask for two things at once, put `&&` between them, which means "and":
`n > 10 && n < 20` is true for 11 to 19. `||` means "or".

To look inside while you work, wrap a value in `dbg!(...)` and press **Run**. What it prints shows
under **Error output (stderr)**, apart from the program's output, so it does not get in the way of
the checks.
