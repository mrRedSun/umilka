fn seconds_in_days(days: u32) -> u32 {
    return days * 24 * 60 * 60;
}

fn main() {
    println!("{}", seconds_in_days(365));
}
