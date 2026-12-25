//! title: Every other number is something else
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(word(0), "something else", "word(0)");
    assert_eq!(word(-1), "something else", "word(-1)");
    assert_eq!(word(1000), "something else", "word(1000)");
}
