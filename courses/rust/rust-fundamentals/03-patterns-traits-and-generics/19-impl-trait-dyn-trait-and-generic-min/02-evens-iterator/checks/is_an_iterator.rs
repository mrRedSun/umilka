//! title: evens_below returns an iterator
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let mut numbers = evens_below(3);
    assert_eq!(numbers.next(), Some(0), "the first number from evens_below(3)");
    assert_eq!(numbers.next(), Some(2), "the second number from evens_below(3)");
    assert_eq!(numbers.next(), None, "after the last number from evens_below(3)");
    assert_eq!(evens_below(0).next(), None, "evens_below(0) gives nothing");
}
