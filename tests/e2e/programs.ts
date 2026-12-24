/** What a learner types into the exercises of the first module. */
const lines = (...text: ReadonlyArray<string>) => `${text.join("\n")}\n`

export const fib = (body: string, signature = "fn fib(n: u32) -> u32") =>
  lines(`${signature} {`, `    ${body}`, "}", "", "fn main() {", '    println!("fib(20) = {}", fib(20));', "}")

export const right = {
  "two-lines": lines("fn main() {", '    println!("Hello, Rust!");', '    println!("I am learning.");', "}"),
  "make-it-mutable": lines(
    "fn main() {",
    "    let mut count = 1;",
    '    println!("count: {count}");',
    "    count = count + 1;",
    '    println!("count: {count}");',
    "}",
  ),
  "seconds-in-days": lines(
    "fn seconds_in_days(days: u32) -> u32 {",
    "    days * 24 * 60 * 60",
    "}",
    "fn main() {",
    '    println!("{}", seconds_in_days(365));',
    "}",
  ),
  "one-type-per-variable": lines(
    'fn takes_u32(x: u32) { println!("u32: {x}"); }',
    'fn takes_i8(y: i8) { println!("i8: {y}"); }',
    "fn main() {",
    "    takes_u32(10);",
    "    takes_i8(10);",
    "}",
  ),
  fibonacci: fib("if n < 2 { n } else { fib(n - 1) + fib(n - 2) }"),
  "change-the-greeting": lines("fn main() {", '    println!("Hello, Rustaceans!");', "}"),
  "call-the-macro": lines("fn main() {", '    println!("Rust is ready.");', "}"),
  "shadowed-total": lines(
    "fn main() {",
    "    let mut total = 10;",
    "    {",
    "        total = total + 5;",
    '        println!("inside: {total}");',
    "    }",
    '    println!("after: {total}");',
    "}",
  ),
  "absolute-value": lines(
    "fn abs(x: i32) -> i32 { if x < 0 { -x } else { x } }",
    'fn main() { println!("{} {} {}", abs(-7), abs(0), abs(12)); }',
  ),
  "number-to-word": lines(
    "fn word(val: i32) -> &'static str {",
    '    match val { 1 => "one", 10 => "ten", 100 => "one hundred", _ => "something else" }',
    "}",
    "fn main() {",
    "    for val in [1, 10, 100, 7] {",
    '        println!("{}", word(val));',
    "    }",
    "}",
  ),
  "sum-to-n": lines(
    "fn sum_to(n: u32) -> u32 { (1..=n).sum() }",
    'fn main() { println!("sum_to(100) = {}", sum_to(100)); }',
  ),
  "power-at-least": lines(
    "fn power_at_least(n: u32) -> u32 {",
    "    let mut power = 1;",
    "    loop {",
    "        if power >= n { break power; }",
    "        power *= 2;",
    "    }",
    "}",
    'fn main() { println!("{}", power_at_least(100)); }',
  ),
  "labelled-search": lines(
    "fn searched_until(target: i32) -> u32 {",
    "    let s = [[5, 6, 7], [8, 9, 10], [21, 15, 32]];",
    "    let mut searched = 0;",
    "    'outer: for row in s {",
    "        for value in row {",
    "            searched += 1;",
    "            if value == target { break 'outer; }",
    "        }",
    "    }",
    "    searched",
    "}",
    'fn main() { println!("searched for 10: {}", searched_until(10)); }',
  ),
  square: lines("fn square(x: i32) -> i32 { x * x }", 'fn main() { println!("square(12) = {}", square(12)); }'),
  fizzbuzz: lines(
    "fn fizzbuzz(n: u32) -> String {",
    "    match (n % 3, n % 5) {",
    '        (0, 0) => format!("FizzBuzz"),',
    '        (0, _) => format!("Fizz"),',
    '        (_, 0) => format!("Buzz"),',
    '        _ => format!("{n}"),',
    "    }",
    "}",
    'fn main() { for n in 1..=15 { println!("{}", fizzbuzz(n)); } }',
  ),
  collatz: lines(
    "fn collatz_length(mut n: i32) -> u32 {",
    "    let mut len = 1;",
    "    while n > 1 {",
    "        n = if n % 2 == 0 { n / 2 } else { 3 * n + 1 };",
    "        len += 1;",
    "    }",
    "    len",
    "}",
    'fn main() { println!("Length: {}", collatz_length(11)); }',
  ),
}

/** The right options of each quiz, question by question. */
export const answers = {
  "values-quiz": [["let temperature: f64 = 20.0;"], ["No"], ["u64"]],
  "fibonacci-overflow": [["Return a u32, and take n as a u32 too"], ["No"], ["6000000000"]],
  "rust-and-this-page-quiz": [
    ["One that works out the squares of 1 to 20 and prints them"],
    [
      "Using memory after it was freed",
      "A data race between two threads",
      "Reading a variable that was never given a value",
    ],
    ["The output limit, after about 655 lines"],
  ],
  "blocks-if-match-quiz": [["1 20"], ["No"], ["No"]],
  "loops-quiz": [["10"], ["No"], ["loop"]],
} as const
