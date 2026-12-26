// Copyright 2022 Google LLC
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
// Modified from Comprehensive Rust (src/tuples-and-arrays/exercise.rs): the stub that
// src/tuples-and-arrays/exercise.md builds from this file, written out as one plain file with the
// mdbook include directives expanded and the hidden header lines replaced by this header; the
// clippy attribute is removed, and `todo!` names `matrix`, which otherwise gives a warning on
// every Run; the comment about rustfmt became one about the row.

fn transpose(matrix: [[i32; 3]; 3]) -> [[i32; 3]; 3] {
    todo!("Transpose {matrix:?}")
}

fn main() {
    let matrix = [
        [101, 102, 103], // the first row
        [201, 202, 203],
        [301, 302, 303],
    ];

    println!("Original:");
    for row in matrix {
        println!("{row:?}");
    }

    let transposed = transpose(matrix);

    println!("\nTransposed:");
    for row in transposed {
        println!("{row:?}");
    }
}
