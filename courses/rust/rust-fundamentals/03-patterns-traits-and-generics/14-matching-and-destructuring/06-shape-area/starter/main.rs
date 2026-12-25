enum Shape {
    Square(u32),
    Rectangle { width: u32, height: u32 },
}

fn area(shape: &Shape) -> u32 {
    match shape {
        Shape::Square(side) => side * side,
        Shape::Rectangle { .. } => todo!("Width times height"),
    }
}

fn is_square(shape: &Shape) -> bool {
    match shape {
        Shape::Square(_) => true,
        Shape::Rectangle { width, height } => width == height,
    }
}

fn main() {
    let square = Shape::Square(4);
    let rectangle = Shape::Rectangle { width: 3, height: 5 };
    println!("{} {} {}", area(&square), area(&rectangle), is_square(&rectangle));
}
