fn sum(values: [i32; 6]) -> i32 {
    let mut total = 0;
    for value in values {
        total += value;
    }
    total
}

fn main() {
    println!("sum: {}", sum([1, 2, 3, 4, 5, 6]));
}
