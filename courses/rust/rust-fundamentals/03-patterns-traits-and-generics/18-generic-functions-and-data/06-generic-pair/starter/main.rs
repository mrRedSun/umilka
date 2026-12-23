struct Pair<T> {
    first: T,
    second: T,
}

fn main() {
    let numbers = Pair { first: 3, second: 9 };
    let letters = Pair { first: 'z', second: 'a' };
    println!("{} {}", numbers.larger(), letters.larger());
}
