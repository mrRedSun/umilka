//! title: A character, and a tuple
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(twice('x'), "'x' and 'x'", "twice('x')");
    assert_eq!(twice((1, true)), "(1, true) and (1, true)", "twice((1, true))");
}
