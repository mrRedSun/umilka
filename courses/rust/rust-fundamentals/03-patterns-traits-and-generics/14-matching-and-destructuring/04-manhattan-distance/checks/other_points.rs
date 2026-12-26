//! title: The origin and points in other quarters
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(manhattan(Point { x: 0, y: 0 }), 0, "the point (0, 0)");
    assert_eq!(manhattan(Point { x: -2, y: -9 }), 11, "the point (-2, -9)");
    assert_eq!(manhattan(Point { x: 5, y: 1 }), 6, "the point (5, 1)");
}
