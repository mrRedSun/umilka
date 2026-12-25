//! title: Numbers near 100
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(fizzbuzz(30), "FizzBuzz", "fizzbuzz(30)");
    assert_eq!(fizzbuzz(98), "98", "fizzbuzz(98)");
    assert_eq!(fizzbuzz(99), "Fizz", "fizzbuzz(99)");
    assert_eq!(fizzbuzz(100), "Buzz", "fizzbuzz(100)");
}
