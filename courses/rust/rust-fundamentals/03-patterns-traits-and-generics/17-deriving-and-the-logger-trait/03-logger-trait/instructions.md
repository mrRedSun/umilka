A small logging utility has a trait `Logger` with a `log` method. Code that logs its progress can then
take any `Logger`: in tests it might keep the messages, and in a finished program send them to another
machine.

Each message has a _verbosity_, a number that says how much of a detail it is: 0 is for what everybody
should see, and higher numbers are for less and less important messages.

`MemoryLogger`, given below, keeps every message in a `Vec<String>`, so that `main` and the checks
can see what was logged. (That is why `log` takes `&mut self`: logging changes the logger.) But it
keeps all messages, whatever their verbosity.

## Task

`VerbosityFilter` is there as a struct, but it is no `Logger` yet. Implement the trait for it, so that
it passes a message on to its `inner` logger only when the verbosity is at most `max_verbosity`.

This is a common pattern: a struct wraps an implementation of a trait, implements the same trait,
and adds behaviour. A later lesson makes the wrapper work with any inner logger.

The program should print:

```text
verbosity=2: Uhoh
```
