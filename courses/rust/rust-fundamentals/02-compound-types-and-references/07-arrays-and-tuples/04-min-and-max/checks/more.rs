//! title: Negative numbers, and all four the same
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(min_max([-4, -9, -1, -5]), (-9, -1), "min_max([-4, -9, -1, -5])");
    assert_eq!(min_max([7, 7, 7, 7]), (7, 7), "min_max([7, 7, 7, 7])");
    assert_eq!(min_max([2, 8, 8, 2]), (2, 8), "min_max([2, 8, 8, 2])");
}
