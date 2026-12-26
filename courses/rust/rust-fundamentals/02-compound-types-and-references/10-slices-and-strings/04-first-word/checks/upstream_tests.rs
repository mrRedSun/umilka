//! title: An empty text, one word, and two words
//! visibility: visible
//! expect: passes
// Copyright 2022 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/testing/unit-tests.md): the three unit tests, as one check.
fn run() {
    assert_eq!(first_word(""), "");
    assert_eq!(first_word("Hello"), "Hello");
    assert_eq!(first_word("Hello World"), "Hello");
}
