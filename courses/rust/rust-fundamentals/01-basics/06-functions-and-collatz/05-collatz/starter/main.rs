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
// Modified from Comprehensive Rust (src/control-flow-basics/exercise.rs): the stub that
// src/control-flow-basics/exercise.md builds from this file, written out as one plain file with the
// mdbook include directives expanded and the hidden header lines replaced by this header; `mut` is
// removed from the parameter and `todo!` names `n`, which otherwise give warnings on every Run.

/// Determine the length of the collatz sequence beginning at `n`.
fn collatz_length(n: i32) -> u32 {
    todo!("Implement this for n = {n}")
}

fn main() {
    println!("Length: {}", collatz_length(11)); // should be 15
}
