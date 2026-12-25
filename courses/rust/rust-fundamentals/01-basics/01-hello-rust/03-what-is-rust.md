---
id: what-is-rust
kind: explainer
title: What is Rust?
---

Rust is a programming language that had its
[1.0 release in 2015](https://blog.rust-lang.org/2015/05/15/Rust-1.0.html). It is a statically
compiled language, in a similar role to C++: the compiler, `rustc`, uses LLVM as its backend.

Rust supports many
[platforms and architectures](https://doc.rust-lang.org/nightly/rustc/platform-support.html):
x86, ARM and WebAssembly, which is how your programs run on this page, on Linux, Mac, Windows and
more. It is used on a wide range of devices: firmware and boot loaders, smart displays, mobile
phones, desktops and servers.

Some of what sets Rust apart:

- **Memory safety at compile time.** Whole classes of memory bugs are prevented before the
  program runs: no uninitialized variables, no double frees, no use after free, no `NULL`
  pointers, no forgotten locked mutexes, no data races between threads, and no iterator
  invalidation.
- **No undefined behaviour at run time.** What a Rust statement does is never left unspecified.
  Array access is bounds checked, and integer overflow is defined: it panics or wraps around.
- **Modern language features.** Enums and pattern matching, generics, calls into other
  languages without overhead, zero-cost abstractions, great compiler errors, a built-in
  dependency manager, built-in support for testing, and excellent editor support through the
  Language Server Protocol.

Every one of these comes back later in the course.

:::details{summary="More to explore"}
Rust fits in the same area as C++: it is flexible, gives a high level of control, and scales down
to very constrained devices such as microcontrollers. It has no runtime and no garbage collector,
and it focuses on reliability and safety without sacrificing performance.

If you know C or C++, Rust's borrow checker removes a whole class of run-time errors, with the
performance you are used to. If you know Java, Go, Python or JavaScript, you keep the memory
safety you have, and gain fast, predictable performance without a garbage collector.
:::
