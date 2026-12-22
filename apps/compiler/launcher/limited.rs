//! limited <cpu seconds> <file bytes> <command> [args...]
//!
//! Sets the resource limits Node cannot set, then becomes the command, so the caller sees the
//! command's own exit status and signal. Runs inside the jail, as the compile user.
//!
//!   RLIMIT_CPU    SIGXCPU at the limit, SIGKILL one second later
//!   RLIMIT_FSIZE  SIGXFSZ when one file grows past it
//!   RLIMIT_CORE   0
//!   oom_score_adj 1000, so the kernel kills the compiler before the process that watches it

use std::os::unix::process::CommandExt;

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

fn fail(what: &str) -> ! {
    eprintln!("limited: {what}: {}", std::io::Error::last_os_error());
    std::process::exit(126)
}

fn limit(resource: i32, current: u64, maximum: u64) {
    // SAFETY: setrlimit reads one Rlimit, which lives for the whole call.
    if unsafe { setrlimit(resource, &Rlimit { current, maximum }) } != 0 {
        fail("setrlimit");
    }
}

fn number(value: Option<String>) -> u64 {
    value.and_then(|v| v.parse().ok()).unwrap_or_else(|| fail("usage"))
}

fn main() {
    let mut args = std::env::args().skip(1);
    let cpu = number(args.next());
    let file = number(args.next());
    let command = args.next().unwrap_or_else(|| fail("usage"));

    limit(RLIMIT_CPU, cpu, cpu + 1);
    limit(RLIMIT_FSIZE, file, file);
    limit(RLIMIT_CORE, 0, 0);
    if std::fs::write("/proc/self/oom_score_adj", "1000").is_err() {
        fail("oom_score_adj");
    }
    // Returns only when it fails.
    let _ = std::process::Command::new(command).args(args).exec();
    fail("exec")
}
