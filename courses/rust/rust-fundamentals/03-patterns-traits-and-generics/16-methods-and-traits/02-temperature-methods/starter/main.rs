struct Temperature {
    celsius: f64,
}

fn main() {
    let today = Temperature { celsius: 25.0 };
    println!("{}°F, freezing: {}", today.fahrenheit(), today.is_freezing());
}
