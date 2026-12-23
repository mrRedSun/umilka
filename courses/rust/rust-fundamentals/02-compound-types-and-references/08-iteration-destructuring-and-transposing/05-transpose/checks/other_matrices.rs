//! title: Other matrices, and transposing twice
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    let lopsided = [[1, 0, 0], [5, 2, 0], [9, 8, 3]];
    assert_eq!(transpose(lopsided), [[1, 5, 9], [0, 2, 8], [0, 0, 3]], "transpose of a triangle");
    let mixed = [[-1, 4, 7], [2, -5, 8], [3, 6, -9]];
    assert_eq!(transpose(transpose(mixed)), mixed, "transposing twice gives the matrix back");
}
