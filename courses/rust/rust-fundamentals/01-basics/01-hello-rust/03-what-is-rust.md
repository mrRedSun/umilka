---
id: what-is-rust
kind: explainer
title: What is Rust?
---

Rust is a programming language that had its
[1.0 release in 2015](https://blog.rust-lang.org/2015/05/15/Rust-1.0.html). Like C and C++, it is a
_compiled_ language: before a program runs, the compiler, `rustc`, translates all of it into
instructions for the machine. Such programs are fast and need little memory, so Rust is used in small
devices as well as in phones, desktops and servers.

Rust is best known for how much it checks for you:

- **Many mistakes are found before the program runs.** One is to read a variable that never got a
  value. Another is to use a piece of memory that the program has already given back. In some
  languages such a program runs, and goes wrong one day. In Rust it does not compile, and the message
  says where the mistake is and often how to fix it.
- **The rest is not left to chance.** Whether a list of five has a tenth element may be known only
  while the program runs. Rust checks then, and stops the program with a message. It never goes on with
  a value that is not there.

The compiler knows the rules of Rust. It does not know what you want: a program that greets the wrong
person is fine Rust. That is why the exercises here have checks.

:::details{summary="More to explore"}
If you know C or C++, Rust gives you the same control and speed, and its compiler rules out a whole
class of bugs with memory. If you know Java, Go, Python or JavaScript, you keep the safety you are used
to. The difference is that Rust has no garbage collector: the compiler works out when memory is given
back, so nothing has to clean up while the program runs.
:::
