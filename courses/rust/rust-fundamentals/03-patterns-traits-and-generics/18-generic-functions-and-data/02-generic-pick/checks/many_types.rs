//! title: advance works for numbers, characters and strings
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(advance((7, 8, 9)), (8, 9, 7), "advance((7, 8, 9))");
    assert_eq!(advance(('x', 'y', 'z')), ('y', 'z', 'x'), "advance(('x', 'y', 'z'))");
    let names = (String::from("Ada"), String::from("Bo"), String::from("Cy"));
    let moved = (String::from("Bo"), String::from("Cy"), String::from("Ada"));
    assert_eq!(advance(names), moved, "advance with three Strings");
}
