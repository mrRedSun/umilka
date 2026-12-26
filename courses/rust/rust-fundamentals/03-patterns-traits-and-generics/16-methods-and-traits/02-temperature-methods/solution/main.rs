struct Temperature {
    celsius: f64,
}

impl Temperature {
    fn fahrenheit(&self) -> f64 {
        self.celsius * 9.0 / 5.0 + 32.0
    }

    fn is_freezing(&self) -> bool {
        self.celsius <= 0.0
    }
}

fn main() {
    let today = Temperature { celsius: 25.0 };
    println!("{}°F, freezing: {}", today.fahrenheit(), today.is_freezing());
}
