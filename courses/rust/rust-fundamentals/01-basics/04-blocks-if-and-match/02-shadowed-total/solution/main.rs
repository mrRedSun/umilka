fn main() {
    let mut total = 10;
    {
        total = total + 5;
        println!("inside: {total}");
    }
    println!("after: {total}");
}
