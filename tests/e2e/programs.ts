/** What a learner types into the sample lessons' exercises. */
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
}

/** The right options of each quiz, question by question. */
export const answers = {
  "values-quiz": [["i64"], ["No"], ["i32", "char", "usize"]],
  "fibonacci-overflow": [["48"], ["No"], ["255"]],
} as const
