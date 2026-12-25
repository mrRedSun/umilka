Three things stand in a queue. When the queue advances, the first one goes to the back and the others
move up. `advance_numbers` and `advance_letters` both do that, each for one type.

Replace them with one generic function, `advance`, and call it in `main`. The program should
still print:

```text
(2, 3, 1) ('b', 'c', 'a')
```
