fn report(found: Option<usize>) {
    if let Some(index) = found {
        println!("found at {index}");
    }
}

fn main() {
    report("hello".find('l'));
    report("hello".find('z'));
}
