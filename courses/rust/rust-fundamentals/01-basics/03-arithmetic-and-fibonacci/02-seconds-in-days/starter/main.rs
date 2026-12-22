fn seconds_in_days(days: u16) -> u16 {
    return days * 24 * 60 * 60;
}

fn main() {
    println!("{}", seconds_in_days(365));
}
