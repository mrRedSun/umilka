// Copyright 2023 Google LLC
// SPDX-License-Identifier: Apache-2.0
// Modified from Comprehensive Rust (src/methods-and-traits/solution.md): the solution on the page,
// with its mdbook include directive expanded; `MemoryLogger` keeps messages in a `Vec<String>` in
// place of `StderrLogger`, `log` takes `&mut self`, and `main` prints what was kept.

trait Logger {
    /// Log a message at the given verbosity level.
    fn log(&mut self, verbosity: u8, message: &str);
}

/// Keeps every message it is given.
struct MemoryLogger {
    lines: Vec<String>,
}

impl Logger for MemoryLogger {
    fn log(&mut self, verbosity: u8, message: &str) {
        self.lines.push(format!("verbosity={verbosity}: {message}"));
    }
}

/// Only log messages up to the given verbosity level.
struct VerbosityFilter {
    max_verbosity: u8,
    inner: MemoryLogger,
}

impl Logger for VerbosityFilter {
    fn log(&mut self, verbosity: u8, message: &str) {
        if verbosity <= self.max_verbosity {
            self.inner.log(verbosity, message);
        }
    }
}

fn main() {
    let mut logger = VerbosityFilter { max_verbosity: 3, inner: MemoryLogger { lines: Vec::new() } };
    logger.log(5, "FYI");
    logger.log(2, "Uhoh");
    for line in logger.inner.lines {
        println!("{line}");
    }
}
