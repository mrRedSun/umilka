//! title: An empty list, and a longer one
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let none: Vec<Box<dyn Shape>> = Vec::new();
    assert_eq!(total_area(&none), 0, "the total of no shapes");
    let many: Vec<Box<dyn Shape>> =
        vec![Box::new(Rectangle(1, 10)), Box::new(Square(3)), Box::new(Square(1)), Box::new(Rectangle(2, 2))];
    assert_eq!(total_area(&many), 24, "10 + 9 + 1 + 4");
}
