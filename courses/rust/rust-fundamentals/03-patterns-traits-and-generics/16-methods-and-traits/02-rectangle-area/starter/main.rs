struct Rectangle {
    width: u32,
    height: u32,
}

fn main() {
    let r = Rectangle { width: 3, height: 5 };
    println!("area: {}, square: {}", r.area(), r.is_square());
}
