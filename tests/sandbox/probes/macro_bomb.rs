// Doubles the token stream at every level.
macro_rules! bomb {
    ($($t:tt)*) => { bomb!($($t)* $($t)*); };
}
fn main() { bomb!(x); }
