//! title: Both ends, strings, and floating-point numbers
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let ages = Bounds { low: 18, high: 65 };
    assert!(ages.contains(&18), "the low end is inside");
    assert!(ages.contains(&65), "the high end is inside");
    assert!(!ages.contains(&17), "just below the low end is outside");
    let words = Bounds { low: String::from("apple"), high: String::from("melon") };
    assert!(words.contains(&String::from("banana")), "banana is between apple and melon");
    assert!(!words.contains(&String::from("pear")), "pear comes after melon");
    let floats = Bounds { low: -1.5, high: 2.5 };
    assert!(floats.contains(&0.0), "0.0 is between -1.5 and 2.5");
}
