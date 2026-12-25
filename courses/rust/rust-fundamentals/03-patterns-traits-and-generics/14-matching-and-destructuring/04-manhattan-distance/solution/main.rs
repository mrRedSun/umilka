struct Point {
    x: i32,
    y: i32,
}

fn manhattan(Point { x, y }: Point) -> i32 {
    x.abs() + y.abs()
}

fn main() {
    println!("distance: {}", manhattan(Point { x: 3, y: -4 }));
}
