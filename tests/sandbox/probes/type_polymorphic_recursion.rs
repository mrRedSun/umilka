struct W<T>(T);
fn grow<T>(x: T, n: u32) -> u32 {
    if n == 0 { 0 } else { grow(W(x), n - 1) + 1 }
}
fn main() { println!("{}", grow(0u8, 3)); }
