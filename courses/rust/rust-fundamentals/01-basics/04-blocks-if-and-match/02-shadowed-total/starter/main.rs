fn main() {
    let total = 10;
    {
        let total = total + 5;
        println!("inside: {total}");
    }
    println!("after: {total}");
}
