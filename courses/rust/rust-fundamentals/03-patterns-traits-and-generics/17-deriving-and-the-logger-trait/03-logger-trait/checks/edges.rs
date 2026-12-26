//! title: A maximum of 0, and of 255
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let mut quiet = VerbosityFilter { max_verbosity: 0, inner: MemoryLogger { lines: Vec::new() } };
    quiet.log(1, "dropped");
    quiet.log(0, "kept");
    assert_eq!(quiet.inner.lines, ["verbosity=0: kept"], "max_verbosity 0");
    let mut loud = VerbosityFilter { max_verbosity: 255, inner: MemoryLogger { lines: Vec::new() } };
    loud.log(255, "everything");
    assert_eq!(loud.inner.lines, ["verbosity=255: everything"], "max_verbosity 255");
}
