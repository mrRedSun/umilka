//! title: Equal values, and owned strings
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(min(-3, -3), -3, "min(-3, -3)");
    assert_eq!(min(String::from("b"), String::from("a")), "a", "min of two Strings");
    assert_eq!(min(u8::MAX, 0), 0, "min(255, 0)");
}
