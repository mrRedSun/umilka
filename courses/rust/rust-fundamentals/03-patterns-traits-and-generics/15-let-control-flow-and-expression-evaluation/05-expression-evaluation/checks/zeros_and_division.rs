//! title: Zeros, and a division
//! visibility: hidden
//! expect: passes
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
// Modified from Comprehensive Rust (src/pattern-matching/exercise.rs): upstream tests as one
// check, with the results wrapped in `Ok`.
fn run() {
    for op in [Operation::Add, Operation::Mul, Operation::Sub] {
        assert_eq!(
            eval(Expression::Op {
                op,
                left: Box::new(Expression::Value(0)),
                right: Box::new(Expression::Value(0))
            }),
            Ok(0)
        );
    }
    assert_eq!(
        eval(Expression::Op {
            op: Operation::Div,
            left: Box::new(Expression::Value(10)),
            right: Box::new(Expression::Value(2)),
        }),
        Ok(5)
    )
}
