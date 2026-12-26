---
id: how-code-runs-here
kind: explainer
title: How code runs here
---

Every program in this course runs right here on the page. Press **Run** on this one:

```rust,editable
# // Original to this course.
fn main() {
    println!("This line is the program's output.");
    eprintln!("This line is its error output.");
}
```

What you see in the program:

- [`fn main()`](code:) is where every Rust program starts. The lines between its curly braces run
  from top to bottom.
- [`println!`](code:) prints a line: the text between the double quotes.
- [`eprintln!`](code:) prints a line to the error output, which is meant for messages about the
  program and is kept apart from its results.

Three things happen when you press **Run**:

1. Your code goes to a server. There the _compiler_ checks the whole program and translates it into
   WebAssembly, a form that browsers can run. If it finds a mistake, you get its message, and
   nothing runs.
2. The translated program comes back, and your browser runs it.
3. What the program prints appears under the code, with the error output under **Error output
   (stderr)**.

The program itself runs only in your browser. That comes with a few limits:

| Limit | What it means |
| --- | --- |
| 5 seconds for each Run | A program that runs longer is stopped. |
| 64 MiB of memory | Plenty for everything in this course. |
| 64 KiB of output | A program that prints more is stopped there. |
| No input | Programs cannot read the keyboard, files or the network. |

Some mistakes show only while a program runs, such as a number that grows larger than its variable
can hold. Rust then stops the program with a message on the error output. This is called a _panic_,
and you will cause a few on purpose.

## Exercises

In an exercise you change the code, press **Run** as often as you like, and press **Check** when
you think you are done. Checks compare what your program prints, or what your functions return,
with what the exercise expects. Some checks are hidden: they try values you have not seen.

If you are stuck, hints come one at a time, and the solution is always there. After looking at
the solution, pass the checks yourself to finish the step.
