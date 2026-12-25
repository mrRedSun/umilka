//! title: pick works for numbers, characters and strings
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(pick(false, 1, 2), 2, "pick(false, 1, 2)");
    assert_eq!(pick(true, 'a', 'b'), 'a', "pick(true, 'a', 'b')");
    assert_eq!(pick(true, String::from("yes"), String::from("no")), "yes", "pick with two Strings");
}
