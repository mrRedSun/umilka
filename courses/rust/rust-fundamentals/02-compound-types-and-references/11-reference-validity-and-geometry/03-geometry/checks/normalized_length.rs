//! title: After normalize, the magnitude is 1
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let mut v = [1.0, 2.0, 9.0];
    normalize(&mut v);
    let length = magnitude(&v);
    assert!((length - 1.0).abs() < 1e-9, "the magnitude after normalize is {length}, expected 1");
}
