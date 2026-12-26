//! title: None, an empty string, and other digits
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(hex_or_die_trying(None), Err(String::from("got None")), "None");
    assert_eq!(hex_or_die_trying(Some(String::new())), Err(String::from("got empty string")), "an empty string");
    assert_eq!(hex_or_die_trying(Some(String::from("7up"))), Ok(7), "\"7up\"");
    assert_eq!(hex_or_die_trying(Some(String::from("A"))), Ok(10), "\"A\"");
}
