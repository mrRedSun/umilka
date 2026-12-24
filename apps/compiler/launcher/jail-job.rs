//! jail-job <cpu seconds> <file bytes> <command> [args...]
//!
//! The first process inside every jail. It runs the command (the compiler) under limits.rs, then
//! writes the finished program, if there is one, to its own standard output. So the job needs no
//! directory that it shares with the host in a writable way.
//!
//! The compiler must not be the first process itself: the kernel drops SIGXCPU and SIGXFSZ for the
//! first process of a PID namespace, and a limit would go unreported. This one ends with the
//! command's exit code, or with 128 and the signal that ended it.

use std::fs::{File, create_dir};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::process::{Command, Stdio, exit};

mod limits;

const PROGRAM: &str = "/job/out/main.wasm";

/// nsjail ends with 255 as well when it cannot set up a job.
fn fail(what: &str, cause: std::io::Error) -> ! {
    eprintln!("jail-job: {what}: {cause}");
    exit(255)
}

fn number(value: Option<String>) -> u64 {
    value.and_then(|v| v.parse().ok()).unwrap_or_else(|| {
        eprintln!("jail-job: usage: jail-job <cpu seconds> <file bytes> <command> [args...]");
        exit(255)
    })
}

fn main() {
    let mut args = std::env::args().skip(1);
    let cpu = number(args.next());
    let file = number(args.next());
    let command = args.next().unwrap_or_default();

    for directory in ["/job/out", "/job/tmp"] {
        if let Err(cause) = create_dir(directory) {
            fail("cannot prepare the job's directories", cause);
        }
    }
    let mut start = Command::new(command);
    start.args(args).stdin(Stdio::null()).stdout(Stdio::null());
    // SAFETY: limits::apply only makes system calls.
    unsafe { start.pre_exec(move || limits::apply(cpu, file)) };
    let status = start.status().unwrap_or_else(|cause| fail("cannot start the command", cause));

    if status.success()
        && let Ok(mut program) = File::open(PROGRAM)
        && let Err(cause) = std::io::copy(&mut program, &mut std::io::stdout())
    {
        fail("cannot hand over the program", cause);
    }
    exit(status.code().unwrap_or_else(|| 128 + status.signal().unwrap_or(0)))
}
