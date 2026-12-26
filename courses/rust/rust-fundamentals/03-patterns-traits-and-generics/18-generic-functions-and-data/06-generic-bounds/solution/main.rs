struct Bounds<T> {
    low: T,
    high: T,
}

impl<T: PartialOrd> Bounds<T> {
    fn contains(&self, value: &T) -> bool {
        *value >= self.low && *value <= self.high
    }
}

fn main() {
    let ages = Bounds { low: 18, high: 65 };
    let letters = Bounds { low: 'a', high: 'f' };
    println!("{} {}", ages.contains(&30), letters.contains(&'z'));
}
