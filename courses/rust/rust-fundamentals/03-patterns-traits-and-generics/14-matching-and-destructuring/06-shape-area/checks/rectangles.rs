//! title: Other rectangles
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(area(&Shape::Rectangle { width: 10, height: 2 }), 20, "a 10 by 2 rectangle");
    assert_eq!(area(&Shape::Rectangle { width: 0, height: 7 }), 0, "a 0 by 7 rectangle");
}
