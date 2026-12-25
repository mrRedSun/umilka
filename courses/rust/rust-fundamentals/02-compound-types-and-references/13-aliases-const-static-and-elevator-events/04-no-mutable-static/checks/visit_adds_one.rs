//! title: visit adds one to the count it is given
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let mut count = 5;
    visit(&mut count);
    assert_eq!(count, 6, "the count after visit from 5");
}
