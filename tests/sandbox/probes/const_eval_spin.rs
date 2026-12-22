// Compile-time CPU burn with the deny-by-default lint switched off.
#![allow(long_running_const_eval)]
const X: u64 = { let mut i = 0u64; while i < u64::MAX { i += 1; } i };
fn main() { println!("{X}"); }
