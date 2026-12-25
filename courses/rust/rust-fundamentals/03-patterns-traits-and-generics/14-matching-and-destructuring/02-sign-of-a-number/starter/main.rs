fn describe(n: i32) -> &'static str {
    match n {
        0 => "zero",
        _ => todo!("Describe {n}"),
    }
}

fn main() {
    println!("{} {} {} {}", describe(-5), describe(0), describe(8), describe(7));
}
