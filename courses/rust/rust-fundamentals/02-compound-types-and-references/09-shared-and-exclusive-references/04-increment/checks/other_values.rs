//! title: increment adds one to any value
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let mut value = -5;
    increment(&mut value);
    assert_eq!(value, -4, "after increment from -5");
    let mut big = 999;
    increment(&mut big);
    increment(&mut big);
    assert_eq!(big, 1001, "after two increments from 999");
}
