fn countdown(from: u32) -> Vec<u32> {
    let mut numbers = Vec::new();
    for n in (1..=from).rev() {
        numbers.push(n);
    }
    numbers
}

fn main() {
    for n in countdown(3) {
        println!("{n}");
    }
    println!("liftoff");
}
