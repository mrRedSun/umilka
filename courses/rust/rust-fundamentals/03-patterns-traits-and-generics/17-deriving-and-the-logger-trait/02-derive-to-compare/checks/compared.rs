//! title: Points compare field by field
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(Point { x: 3, y: 4 }, Point { x: 3, y: 4 });
    assert_ne!(Point { x: 3, y: 4 }, Point { x: 4, y: 3 });
}
