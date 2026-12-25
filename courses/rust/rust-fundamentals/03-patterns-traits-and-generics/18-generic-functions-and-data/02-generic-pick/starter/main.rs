fn advance_numbers(queue: (i32, i32, i32)) -> (i32, i32, i32) {
    let (first, second, third) = queue;
    (second, third, first)
}

fn advance_letters(queue: (char, char, char)) -> (char, char, char) {
    let (first, second, third) = queue;
    (second, third, first)
}

fn main() {
    println!("{:?} {:?}", advance_numbers((1, 2, 3)), advance_letters(('a', 'b', 'c')));
}
