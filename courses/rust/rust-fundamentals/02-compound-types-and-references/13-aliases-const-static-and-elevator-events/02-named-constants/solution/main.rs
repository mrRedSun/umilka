const SECONDS_PER_MINUTE: u32 = 60;
const MINUTES_PER_HOUR: u32 = 60;

fn minutes_to_seconds(minutes: u32) -> u32 {
    minutes * SECONDS_PER_MINUTE
}

fn hours_to_seconds(hours: u32) -> u32 {
    hours * MINUTES_PER_HOUR * SECONDS_PER_MINUTE
}

fn main() {
    println!("90 minutes is {} seconds", minutes_to_seconds(90));
    println!("2 hours is {} seconds", hours_to_seconds(2));
}
