// Linear recursion far past the default limit.
#![recursion_limit = "1000000"]
macro_rules! deep {
    (@ $n:expr) => { $n };
    ($h:tt $($t:tt)*) => { deep!($($t)*) + 1 };
    () => { 0 };
}
macro_rules! many { () => { deep!(x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x) }; }
macro_rules! nest { () => { nest!() }; }
fn main() { let _ = many!(); nest!(); }
