//! title: Strings
//! visibility: hidden
//! expect: passes
// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/generics/exercise.md): upstream tests on the page, as a
// check.
fn run() {
    assert_eq!(min("hello", "goodbye"), "goodbye");
    assert_eq!(min("bat", "armadillo"), "armadillo");
}
