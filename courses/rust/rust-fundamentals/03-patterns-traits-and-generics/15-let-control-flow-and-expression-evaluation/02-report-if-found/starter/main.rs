fn report(found: Option<usize>) {
    match found {
        Some(index) => println!("found at {index}"),
        None => println!("not found"),
    }
}

fn main() {
    report("hello".find('l'));
    report("hello".find('z'));
}
