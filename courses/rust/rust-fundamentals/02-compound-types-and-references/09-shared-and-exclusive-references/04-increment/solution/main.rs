fn increment(value: &mut i32) {
    *value += 1;
}

fn main() {
    let mut count = 0;
    increment(&mut count);
    increment(&mut count);
    println!("count: {count}");
}
