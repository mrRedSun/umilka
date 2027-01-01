fn describe(n: i32) -> &'static str {
    match n {
        0 => "zero",
        n if n < 0 => "negative",
        n if n % 2 == 0 => "even",
        _ => "odd",
    }
}

fn main() {
    println!("{} {} {} {}", describe(-5), describe(0), describe(8), describe(7));
}
