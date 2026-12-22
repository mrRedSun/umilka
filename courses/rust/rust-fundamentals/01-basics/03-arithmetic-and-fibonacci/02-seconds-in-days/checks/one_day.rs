//! title: One day is 86400 seconds
//! visibility: hidden
//! expect: passes
fn run() {
    // `as u64` lets this check accept any unsigned or signed type wide enough.
    assert_eq!(seconds_in_days(1) as u64, 86400);
}
