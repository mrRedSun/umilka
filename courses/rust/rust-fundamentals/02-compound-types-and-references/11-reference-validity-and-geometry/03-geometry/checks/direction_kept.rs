//! title: normalize keeps the direction, with negative coordinates too
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let seven = magnitude(&[-2.0, -3.0, 6.0]);
    assert!((seven - 7.0).abs() < 1e-9, "magnitude(&[-2.0, -3.0, 6.0]) is {seven}, expected 7");
    let mut v = [-2.0, -3.0, 6.0];
    normalize(&mut v);
    let expected = [-2.0 / 7.0, -3.0 / 7.0, 6.0 / 7.0];
    for i in 0..3 {
        assert!((v[i] - expected[i]).abs() < 1e-9, "coordinate {i} is {}, expected {}", v[i], expected[i]);
    }
}
