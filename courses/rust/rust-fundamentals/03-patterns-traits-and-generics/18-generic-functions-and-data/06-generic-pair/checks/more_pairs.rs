//! title: Equal values, strings, and floating-point numbers
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let same = Pair { first: 4, second: 4 };
    assert!(std::ptr::eq(same.larger(), &same.first), "equal values give first");
    let words = Pair { first: String::from("apple"), second: String::from("banana") };
    assert_eq!(words.larger(), "banana", "the larger of two Strings");
    let floats = Pair { first: -1.5, second: -2.5 };
    assert_eq!(*floats.larger(), -1.5, "the larger of -1.5 and -2.5");
}
