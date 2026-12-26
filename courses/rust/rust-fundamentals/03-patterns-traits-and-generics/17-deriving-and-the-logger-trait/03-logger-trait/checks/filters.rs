//! title: Messages up to the maximum pass, and others do not
//! visibility: visible
//! expect: passes
// Original to this course.
fn run() {
    let mut logger = VerbosityFilter { max_verbosity: 1, inner: MemoryLogger { lines: Vec::new() } };
    logger.log(0, "zero");
    logger.log(1, "one");
    logger.log(2, "two");
    assert_eq!(logger.inner.lines, ["verbosity=0: zero", "verbosity=1: one"], "the messages kept with max_verbosity 1");
}
