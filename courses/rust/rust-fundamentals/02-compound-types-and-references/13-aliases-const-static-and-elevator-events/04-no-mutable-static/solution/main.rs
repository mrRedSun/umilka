fn visit(visits: &mut u32) {
    *visits += 1;
}

fn main() {
    let mut visits = 0;
    visit(&mut visits);
    visit(&mut visits);
    println!("visits: {visits}");
}
