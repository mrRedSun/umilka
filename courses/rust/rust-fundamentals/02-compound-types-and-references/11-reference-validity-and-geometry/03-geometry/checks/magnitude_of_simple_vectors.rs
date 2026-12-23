//! title: The magnitude of a unit vector and of (3, 4, 0)
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let unit = magnitude(&[0.0, 1.0, 0.0]);
    assert!((unit - 1.0).abs() < 1e-9, "magnitude(&[0.0, 1.0, 0.0]) is {unit}, expected 1");
    let five = magnitude(&[3.0, 4.0, 0.0]);
    assert!((five - 5.0).abs() < 1e-9, "magnitude(&[3.0, 4.0, 0.0]) is {five}, expected 5");
}
