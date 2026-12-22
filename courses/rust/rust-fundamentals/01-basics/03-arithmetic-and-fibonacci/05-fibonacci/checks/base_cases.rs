//! title: fib(0) is 0 and fib(1) is 1
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(fib(0), 0, "fib(0)");
    assert_eq!(fib(1), 1, "fib(1)");
}
