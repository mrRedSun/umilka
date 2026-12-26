//! title: Freezing, and below it
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let zero = Temperature { celsius: 0.0 };
    assert_eq!(zero.fahrenheit(), 32.0, "0 °C in Fahrenheit");
    assert!(zero.is_freezing(), "0 °C is freezing");
    let cold = Temperature { celsius: -40.0 };
    assert_eq!(cold.fahrenheit(), -40.0, "-40 °C in Fahrenheit");
    assert!(cold.is_freezing(), "-40 °C is freezing");
    assert!(!Temperature { celsius: 0.5 }.is_freezing(), "0.5 °C is not freezing");
}
