Write a recursive evaluator for arithmetic expressions.

A small expression such as `10 + 20`, which evaluates to `30`, can be written as a tree:

```text
      +
     / \
   10   20
```

A bigger one, `(10 * 9) + ((3 - 4) * 5)`, which evaluates to `85`, is a bigger tree:

```text
             +
          /     \
        *         *
       / \       / \
     10   9     -   5
               / \
              3   4
```

In code, the tree has two types, `Operation` and `Expression`, given in the starter. An expression has
other expressions inside, so there is no telling how large it is. That is why each side is a `Box`: it
keeps its value in another place in memory, and is itself always the same size. `Box::new` puts a value
into a box, and `*` takes it out. A later module says more.

A function that calls itself can go through such a type. This one counts the links of a chain:

```rust,ignore
# // Original to this course.
enum Chain {
    End,
    Link(Box<Chain>),
}

fn length(chain: Chain) -> u32 {
    match chain {
        Chain::End => 0,
        Chain::Link(rest) => 1 + length(*rest),
    }
}
```

The chain that is only an `End` has the length 0. Any other is one link longer than the rest of it.

## Task

Write `eval`, which returns `Ok` with the value of an expression. Dividing by zero would panic, so
`eval` returns `Err(String::from("division by zero"))` instead.

Press **Run** to see what `main` prints, and **Check** to test `eval`. Some checks are hidden.
