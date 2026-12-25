fn evens_below(limit: u32) -> Vec<u32> {
    let mut numbers = Vec::new();
    for n in 0..limit {
        if n % 2 == 0 {
            numbers.push(n);
        }
    }
    numbers
}

fn main() {
    for n in evens_below(7) {
        println!("{n}");
    }
    println!("done");
}
