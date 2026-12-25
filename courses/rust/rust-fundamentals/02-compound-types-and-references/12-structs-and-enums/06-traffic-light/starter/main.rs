enum Light {
    Red,
    Yellow,
    Green,
}

fn seconds(light: Light) -> u32 {
    match light {
        Light::Red => 30,
        _ => todo!("Yellow and green"),
    }
}

fn main() {
    println!("{} {} {}", seconds(Light::Red), seconds(Light::Yellow), seconds(Light::Green));
}
