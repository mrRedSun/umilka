struct Point {
    x: i32,
    y: i32,
}

fn manhattan(point: Point) -> i32 {
    todo!("The distance of ({}, {}) from the origin", point.x, point.y)
}

fn main() {
    println!("distance: {}", manhattan(Point { x: 3, y: -4 }));
}
