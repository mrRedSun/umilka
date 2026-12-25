struct Bounds<T> {
    low: T,
    high: T,
}

fn main() {
    let ages = Bounds { low: 18, high: 65 };
    let letters = Bounds { low: 'a', high: 'f' };
    println!("{} {}", ages.contains(&30), letters.contains(&'z'));
}
