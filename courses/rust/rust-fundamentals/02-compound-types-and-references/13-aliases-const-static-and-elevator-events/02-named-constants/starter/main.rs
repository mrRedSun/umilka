fn minutes_to_seconds(minutes: u32) -> u32 {
    minutes * 60
}

fn hours_to_seconds(hours: u32) -> u32 {
    hours * 60 * 60
}

fn main() {
    println!("90 minutes is {} seconds", minutes_to_seconds(90));
    println!("2 hours is {} seconds", hours_to_seconds(2));
}
