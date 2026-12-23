fn sum_to(n: u32) -> u32 {
    let mut total = 0;
    for i in 1..=n {
        total = total + i;
    }
    total
}

fn main() {
    println!("sum_to(100) = {}", sum_to(100));
}
