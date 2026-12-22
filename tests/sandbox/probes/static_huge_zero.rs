// 1 GiB of zeros: past the 64 MiB memory cap.
static A: [u8; 1 << 30] = [0; 1 << 30];
fn main() { println!("{}", A[std::hint::black_box(7)]); }
