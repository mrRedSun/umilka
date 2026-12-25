In this program, `main` calls two things that print a line:

```rust,ignore
fn greet() {
    println!("Good morning!");
}

fn main() {
    greet();
    println!("How are you?");
}
```

`greet` is a function, and you call a function with its name and round brackets. `println!` is a
_macro_: the compiler first puts longer code in the place of the call, and then compiles that code. A
macro is called much like a function, but with a `!` between its name and the brackets. The `!` tells
the compiler, and everybody who reads the program, that this is a macro.

## Task

This program does not compile. Press **Run** and read the error, then fix the program so that it
prints:

```text
Rust is ready.
```
