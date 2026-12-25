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

Three things happen when you press **Run**:

1. Your code goes to a server, where the Rust compiler turns it into WebAssembly.
2. The WebAssembly comes back, and your browser runs it.
3. What the program prints appears under the code. What it writes to its error output, such as
   the message of a panic, is shown apart, under **Error output (stderr)**.

The program itself runs only in your browser. That comes with a few limits:

| Limit | What it means |
| --- | --- |
| 5 seconds for each Run | A program that runs longer is stopped. |
| 64 MiB of memory | Plenty for everything in this course. |
| 64 KiB of output | A program that prints more is stopped there. |
| No input | Programs cannot read the keyboard, files or the network. |

Programs are built like a debug build, so mistakes such as an integer that grows too large stop
the program with a panic instead of going unnoticed.

## Exercises

In an exercise you change the code, press **Run** as often as you like, and press **Check** when
you think you are done. Checks compare what your program prints, or what your functions return,
with what the exercise expects. Some checks are hidden: they try values you have not seen.

If you are stuck, hints come one at a time, and the solution is always there. After looking at
the solution, pass the checks yourself to finish the step.
