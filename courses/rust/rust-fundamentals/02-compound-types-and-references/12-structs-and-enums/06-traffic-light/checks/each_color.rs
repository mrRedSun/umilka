//! title: Each color has its own time
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(seconds(Light::Red), 30, "seconds(Light::Red)");
    assert_eq!(seconds(Light::Yellow), 3, "seconds(Light::Yellow)");
    assert_eq!(seconds(Light::Green), 25, "seconds(Light::Green)");
}
