//! title: The sequences from 1, 2 and 3
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(collatz_length(1), 1, "collatz_length(1)");
    assert_eq!(collatz_length(2), 2, "collatz_length(2)");
    assert_eq!(collatz_length(3), 8, "collatz_length(3)");
}
