//! title: Other distances and times
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let MetersPerSecond(speed) = Meters(42).per(&Seconds(7));
    assert_eq!(speed, 6, "Meters(42) per Seconds(7)");
    let MetersPerSecond(still) = Meters(0).per(&Seconds(9));
    assert_eq!(still, 0, "Meters(0) per Seconds(9)");
}
