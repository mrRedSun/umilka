fn min_max(values: [i32; 4]) -> (i32, i32) {
    todo!("Find the smallest and the largest of {values:?}")
}

fn main() {
    let result = min_max([3, 9, 1, 5]);
    println!("min: {}, max: {}", result.0, result.1);
}
