//! title: Division by zero is an error, even deep in the tree
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let by_zero = |left: i64| Expression::Op {
        op: Operation::Div,
        left: Box::new(Expression::Value(left)),
        right: Box::new(Expression::Value(0)),
    };
    assert_eq!(eval(by_zero(1)), Err(String::from("division by zero")), "1 / 0");
    let deep = Expression::Op {
        op: Operation::Add,
        left: Box::new(Expression::Value(2)),
        right: Box::new(by_zero(0)),
    };
    assert_eq!(eval(deep), Err(String::from("division by zero")), "2 + (0 / 0)");
}
