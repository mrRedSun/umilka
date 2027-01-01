The [Collatz sequence](https://en.wikipedia.org/wiki/Collatz_conjecture) starts at any number
greater than zero, and each number decides the next one:

- If it is 1, the sequence ends there.
- If it is even, the next number is half of it.
- If it is odd, the next number is three times it, plus one.

For example, starting at 3:

- 3 is odd, so the next is 3 × 3 + 1 = 10;
- 10 is even, so the next is 10 / 2 = 5;
- 5 is odd, so the next is 3 × 5 + 1 = 16;
- 16 is even, so the next is 16 / 2 = 8;
- 8 is even, so the next is 8 / 2 = 4;
- 4 is even, so the next is 4 / 2 = 2;
- 2 is even, so the next is 1; and
- the sequence ends.

The sequence 3, 10, 5, 16, 8, 4, 2, 1 has 8 numbers, so its length is 8.

## Task

Write `collatz_length`, which returns the length of the sequence that starts at `n`. Replace the
`todo!`.

Press **Run** to see what `main` prints, and **Check** to test your function. Some checks are
hidden.
