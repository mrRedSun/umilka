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

In code, the tree has two types, `Operation` and `Expression`, given in the starter. `Box` is a
smart pointer that a later module covers: an expression is boxed with `Box::new`, and `*` unboxes
one, so `eval(*left)` evaluates the left side.

Write `eval`, which returns `Ok` with the value of an expression. Dividing by zero would panic, so
`eval` returns `Err(String::from("division by zero"))` instead.

Press **Run** to see what `main` prints, and **Check** to test `eval`. Some checks are hidden.
