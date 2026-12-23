fn countdown(from: u32) -> impl Iterator<Item = u32> {
    (1..=from).rev()
}

fn main() {
    for n in countdown(3) {
        println!("{n}");
    }
    println!("liftoff");
}
