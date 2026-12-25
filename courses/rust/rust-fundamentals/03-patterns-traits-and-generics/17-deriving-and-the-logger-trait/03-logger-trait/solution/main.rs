// Copyright 2024 Google LLC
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
// Modified from Comprehensive Rust (src/methods-and-traits/exercise.rs): the solution;
// `MemoryLogger` keeps messages in a `Vec<String>` in place of `StderrLogger`, `log` takes
// `&mut self`, and `main` prints what was kept.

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
