//! title: The first number, the last, and one that is not there
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(searched_until(5), 1, "searched_until(5)");
    assert_eq!(searched_until(32), 9, "searched_until(32)");
    assert_eq!(searched_until(99), 9, "searched_until(99)");
}
