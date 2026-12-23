trait Shape {
    fn area(&self) -> u32;
}

struct Square(u32);
struct Rectangle(u32, u32);

impl Shape for Square {
    fn area(&self) -> u32 {
        self.0 * self.0
    }
}

impl Shape for Rectangle {
    fn area(&self) -> u32 {
        self.0 * self.1
    }
}

fn total_area(shapes: &[Box<dyn Shape>]) -> u32 {
    let mut total = 0;
    for shape in shapes {
        total += shape.area();
    }
    total
}

fn main() {
    let shapes: Vec<Box<dyn Shape>> = vec![Box::new(Square(2)), Box::new(Rectangle(3, 4))];
    println!("total: {}", total_area(&shapes));
}
