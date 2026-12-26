//! title: Other widths and heights
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let MetersSquared(square) = area(&Meters(7), &Meters(7));
    assert_eq!(square, 49, "area of 7 by 7");
    let MetersSquared(flat) = area(&Meters(0), &Meters(12));
    assert_eq!(flat, 0, "area of 0 by 12");
}
