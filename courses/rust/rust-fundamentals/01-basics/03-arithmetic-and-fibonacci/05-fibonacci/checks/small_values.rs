//! title: fib(1) through fib(10)
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let expected = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55];
    for (n, want) in (1..=10).zip(expected) {
        assert_eq!(fib(n), want, "fib({n})");
    }
}
