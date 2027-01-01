//! title: abs leaves zero and positive numbers alone
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(abs(0), 0, "abs(0)");
    assert_eq!(abs(12), 12, "abs(12)");
    assert_eq!(abs(2147483647), 2147483647, "abs(i32::MAX)");
    assert_eq!(abs(-2147483647), 2147483647, "abs(-i32::MAX)");
}
