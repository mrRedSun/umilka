/// The smallest power of two that is at least `n`.
fn power_at_least(n: u32) -> u32 {
    let mut power = 1;
    loop {
        if power >= n {
            break power;
        }
        power = power * 2;
    }
}

fn main() {
    println!("{}", power_at_least(100));
}
