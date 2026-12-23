//! title: A space first, and three words
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(first_word(" leading"), "", "first_word(\" leading\")");
    assert_eq!(first_word("a b c"), "a", "first_word(\"a b c\")");
    assert_eq!(first_word("grüße aus Kyjiw"), "grüße", "first_word(\"grüße aus Kyjiw\")");
}
