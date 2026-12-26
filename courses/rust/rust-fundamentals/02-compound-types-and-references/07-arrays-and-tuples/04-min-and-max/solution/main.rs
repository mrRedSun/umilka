fn min_max(values: [i32; 4]) -> (i32, i32) {
    let mut min = values[0];
    let mut max = values[0];
    for value in values {
        if value < min {
            min = value;
        }
        if value > max {
            max = value;
        }
    }
    (min, max)
}

fn main() {
    let result = min_max([3, 9, 1, 5]);
    println!("min: {}, max: {}", result.0, result.1);
}
