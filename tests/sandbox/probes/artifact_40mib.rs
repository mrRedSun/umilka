// A 40 MiB data segment: fits the memory cap, but the artifact is past RLIMIT_FSIZE (16 MiB).
static A: [u8; 40 << 20] = [1; 40 << 20];
fn main() { println!("{}", A[std::hint::black_box(7)]); }
