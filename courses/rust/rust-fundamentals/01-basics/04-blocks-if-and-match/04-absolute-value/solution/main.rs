fn abs(x: i32) -> i32 {
    if x < 0 { -x } else { x }
}

fn main() {
    println!("{} {} {}", abs(-7), abs(0), abs(12));
}
