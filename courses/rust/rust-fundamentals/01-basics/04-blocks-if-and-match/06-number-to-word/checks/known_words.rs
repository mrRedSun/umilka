//! title: word knows one, ten and one hundred
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(word(1), "one", "word(1)");
    assert_eq!(word(10), "ten", "word(10)");
    assert_eq!(word(100), "one hundred", "word(100)");
}
