// 256 MiB of non-zero data: rustc must materialise it.
static A: [u8; 1 << 28] = [1; 1 << 28];
fn main() { println!("{}", A[std::hint::black_box(7)]); }
