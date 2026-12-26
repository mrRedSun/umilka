//! title: Another cat says its own name
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let cat = Cat { name: String::from("Mila") };
    assert_eq!(cat.talk(), "Meow, I am Mila.", "a cat named Mila");
}
