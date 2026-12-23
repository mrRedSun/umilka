// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/control-flow-basics/break-continue/labels.md): the search
// is a function of the target, and its `break` has lost the label.

fn searched_until(target: i32) -> u32 {
    let s = [[5, 6, 7], [8, 9, 10], [21, 15, 32]];
    let mut elements_searched = 0;
    for i in 0..=2 {
        for j in 0..=2 {
            elements_searched += 1;
            if s[i][j] == target {
                break;
            }
        }
    }
    elements_searched
}

fn main() {
    println!("searched for 10: {}", searched_until(10));
}
