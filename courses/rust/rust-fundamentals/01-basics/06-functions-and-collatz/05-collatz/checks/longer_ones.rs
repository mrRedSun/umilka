//! title: Longer sequences
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(collatz_length(7), 17, "collatz_length(7)");
    assert_eq!(collatz_length(27), 112, "collatz_length(27)");
    assert_eq!(collatz_length(97), 119, "collatz_length(97)");
    assert_eq!(collatz_length(871), 179, "collatz_length(871)");
}
