fn advance<T>(queue: (T, T, T)) -> (T, T, T) {
    let (first, second, third) = queue;
    (second, third, first)
}

fn main() {
    println!("{:?} {:?}", advance((1, 2, 3)), advance(('a', 'b', 'c')));
}
