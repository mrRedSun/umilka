//! title: Numbers at the edges
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(describe(-1), "negative", "describe(-1)");
    assert_eq!(describe(-2), "negative", "describe(-2)");
    assert_eq!(describe(1), "odd", "describe(1)");
    assert_eq!(describe(2), "even", "describe(2)");
    assert_eq!(describe(i32::MAX), "odd", "describe(i32::MAX)");
}
