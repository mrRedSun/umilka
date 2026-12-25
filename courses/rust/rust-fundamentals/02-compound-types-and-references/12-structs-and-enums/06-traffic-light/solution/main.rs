enum Light {
    Red,
    Yellow,
    Green,
}

fn seconds(light: Light) -> u32 {
    match light {
        Light::Red => 30,
        Light::Yellow => 3,
        Light::Green => 25,
    }
}

fn main() {
    println!("{} {} {}", seconds(Light::Red), seconds(Light::Yellow), seconds(Light::Green));
}
