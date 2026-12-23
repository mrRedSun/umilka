//! title: Integers and characters
//! visibility: visible
//! expect: passes
// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/exercise.md): upstream tests on the page, as a
// check.
fn run() {
    assert_eq!(min(0, 10), 0);
    assert_eq!(min(500, 123), 123);
    assert_eq!(min('a', 'z'), 'a');
    assert_eq!(min('7', '1'), '1');
}
