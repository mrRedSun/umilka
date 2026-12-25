fn evens_below(limit: u32) -> impl Iterator<Item = u32> {
    (0..limit).step_by(2)
}

fn main() {
    for n in evens_below(7) {
        println!("{n}");
    }
    println!("done");
}
