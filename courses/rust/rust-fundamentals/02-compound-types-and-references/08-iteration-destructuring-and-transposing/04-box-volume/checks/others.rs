//! title: A cube, and a flat box
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(volume((5, 5, 5)), 125, "volume((5, 5, 5))");
    assert_eq!(volume((7, 0, 3)), 0, "volume((7, 0, 3))");
}
