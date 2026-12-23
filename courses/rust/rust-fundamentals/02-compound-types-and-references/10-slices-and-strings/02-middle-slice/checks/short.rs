//! title: Three elements, and two
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(middle(&[1, 2, 3]), [2], "middle(&[1, 2, 3])");
    assert_eq!(middle(&[1, 2]), [], "middle(&[1, 2])");
}
