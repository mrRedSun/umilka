//! Resource limits of one process, shared by `limited` (dev) and `jail-job` (nsjail).
//!
//!   RLIMIT_CPU    SIGXCPU at the limit, SIGKILL one second later
//!   RLIMIT_FSIZE  SIGXFSZ when one file grows past it
//!   RLIMIT_CORE   0

use std::io::{Error, Result};

#[repr(C)]
struct Rlimit {
    current: u64,
    maximum: u64,
}
unsafe extern "C" {
    fn setrlimit(resource: i32, limit: *const Rlimit) -> i32;
}
// Linux on x86_64 and aarch64.
const RLIMIT_CPU: i32 = 0;
const RLIMIT_FSIZE: i32 = 1;
const RLIMIT_CORE: i32 = 4;

fn limit(resource: i32, current: u64, maximum: u64) -> Result<()> {
    // SAFETY: setrlimit reads one Rlimit, which lives for the whole call.
    match unsafe { setrlimit(resource, &Rlimit { current, maximum }) } {
        0 => Ok(()),
        _ => Err(Error::last_os_error()),
    }
}

/// Limits this process and whatever it becomes or starts. Allocates nothing, so it may run between
/// fork and exec.
pub fn apply(cpu_seconds: u64, file_bytes: u64) -> Result<()> {
    limit(RLIMIT_CPU, cpu_seconds, cpu_seconds + 1)?;
    limit(RLIMIT_FSIZE, file_bytes, file_bytes)?;
    limit(RLIMIT_CORE, 0, 0)
}
