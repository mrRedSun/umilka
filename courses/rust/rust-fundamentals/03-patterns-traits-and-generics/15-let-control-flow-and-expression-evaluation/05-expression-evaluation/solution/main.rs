// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
// Modified from Comprehensive Rust (src/pattern-matching/exercise.rs): `eval` returns a `Result`,
// with an error for division by zero; a `main` stands in for the tests, and the mdbook ANCHOR
// markers are removed.

#![allow(dead_code)]

/// An operation to perform on two subexpressions.
#[derive(Debug)]
enum Operation {
    Add,
    Sub,
    Mul,
    Div,
}

/// An expression, in tree form.
#[derive(Debug)]
enum Expression {
    /// An operation on two subexpressions.
    Op { op: Operation, left: Box<Expression>, right: Box<Expression> },

    /// A literal value
    Value(i64),
}

fn eval(e: Expression) -> Result<i64, String> {
    match e {
        Expression::Op { op, left, right } => {
            let left = eval(*left)?;
            let right = eval(*right)?;
            match op {
                Operation::Add => Ok(left + right),
                Operation::Sub => Ok(left - right),
                Operation::Mul => Ok(left * right),
                Operation::Div => {
                    if right == 0 {
                        Err(String::from("division by zero"))
                    } else {
                        Ok(left / right)
                    }
                }
            }
        }
        Expression::Value(v) => Ok(v),
    }
}

fn main() {
    let term1 = Expression::Op {
        op: Operation::Mul,
        left: Box::new(Expression::Value(10)),
        right: Box::new(Expression::Value(9)),
    };
    let term2 = Expression::Op {
        op: Operation::Mul,
        left: Box::new(Expression::Op {
            op: Operation::Sub,
            left: Box::new(Expression::Value(3)),
            right: Box::new(Expression::Value(4)),
        }),
        right: Box::new(Expression::Value(5)),
    };
    let sum = Expression::Op { op: Operation::Add, left: Box::new(term1), right: Box::new(term2) };
    println!("{:?}", eval(sum));

    let by_zero = Expression::Op {
        op: Operation::Div,
        left: Box::new(Expression::Value(1)),
        right: Box::new(Expression::Value(0)),
    };
    println!("{:?}", eval(by_zero));
}
