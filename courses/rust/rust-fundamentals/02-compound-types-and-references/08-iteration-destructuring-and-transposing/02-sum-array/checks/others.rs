//! title: Zeros, and negative numbers
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(sum([0; 6]), 0, "sum([0; 6])");
    assert_eq!(sum([-1, 2, -3, 4, -5, 6]), 3, "sum([-1, 2, -3, 4, -5, 6])");
}
