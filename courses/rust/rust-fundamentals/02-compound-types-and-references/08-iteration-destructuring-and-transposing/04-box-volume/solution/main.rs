fn volume(sides: (u32, u32, u32)) -> u32 {
    let (width, height, depth) = sides;
    width * height * depth
}

fn main() {
    println!("volume: {}", volume((2, 3, 4)));
}
