//! title: Zero and larger numbers
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(power_at_least(0), 1, "power_at_least(0)");
    assert_eq!(power_at_least(1000), 1024, "power_at_least(1000)");
    assert_eq!(power_at_least(65536), 65536, "power_at_least(65536)");
}
