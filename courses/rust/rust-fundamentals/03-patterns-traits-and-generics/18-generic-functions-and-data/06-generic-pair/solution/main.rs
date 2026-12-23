struct Pair<T> {
    first: T,
    second: T,
}

impl<T: PartialOrd> Pair<T> {
    fn larger(&self) -> &T {
        if self.second > self.first { &self.second } else { &self.first }
    }
}

fn main() {
    let numbers = Pair { first: 3, second: 9 };
    let letters = Pair { first: 'z', second: 'a' };
    println!("{} {}", numbers.larger(), letters.larger());
}
