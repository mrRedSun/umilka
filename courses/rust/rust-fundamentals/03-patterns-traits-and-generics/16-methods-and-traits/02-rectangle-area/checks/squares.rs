//! title: A square, and an empty rectangle
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let square = Rectangle { width: 4, height: 4 };
    assert_eq!(square.area(), 16, "area of a 4 by 4 square");
    assert!(square.is_square(), "a 4 by 4 rectangle is a square");
    let empty = Rectangle { width: 0, height: 9 };
    assert_eq!(empty.area(), 0, "area of a 0 by 9 rectangle");
    assert!(!empty.is_square(), "a 0 by 9 rectangle is not a square");
}
