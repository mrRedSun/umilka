//! limited <cpu seconds> <file bytes> <command> [args...]
//!
//! Sets the resource limits Node cannot set (limits.rs), then becomes the command, so the caller
//! sees the command's own exit status and signal. Runs inside the dev jail, as the compile user.
//! It also sets oom_score_adj to 1000, so the kernel kills the compiler before the process that
//! watches it.

use std::os::unix::process::CommandExt;

mod limits;

fn fail(what: &str) -> ! {
    eprintln!("limited: {what}: {}", std::io::Error::last_os_error());
    std::process::exit(126)
}

fn number(value: Option<String>) -> u64 {
    value.and_then(|v| v.parse().ok()).unwrap_or_else(|| fail("usage"))
}

fn main() {
    let mut args = std::env::args().skip(1);
    let cpu = number(args.next());
    let file = number(args.next());
    let command = args.next().unwrap_or_else(|| fail("usage"));

    if limits::apply(cpu, file).is_err() {
        fail("setrlimit");
    }
    if std::fs::write("/proc/self/oom_score_adj", "1000").is_err() {
        fail("oom_score_adj");
    }
    // Returns only when it fails.
    let _ = std::process::Command::new(command).args(args).exec();
    fail("exec")
}
