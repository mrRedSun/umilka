//! title: countdown returns an iterator
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let mut numbers = countdown(2);
    assert_eq!(numbers.next(), Some(2), "the first number from countdown(2)");
    assert_eq!(numbers.next(), Some(1), "the second number from countdown(2)");
    assert_eq!(numbers.next(), None, "after the last number from countdown(2)");
    assert_eq!(countdown(0).next(), None, "countdown(0) gives nothing");
}
