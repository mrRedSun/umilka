//! jail-enter <cgroup directory> <command> [args...]
//!
//! Joins the job's cgroup, then becomes the command (nsjail). Node cannot start a process inside a
//! cgroup, and moving it there afterwards would leave a moment without limits.

use std::os::unix::process::CommandExt;

fn fail(what: &str, cause: std::io::Error) -> ! {
    eprintln!("jail-enter: {what}: {cause}");
    std::process::exit(255)
}

fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(cgroup), Some(command)) = (args.next(), args.next()) else {
        eprintln!("jail-enter: usage: jail-enter <cgroup directory> <command> [args...]");
        std::process::exit(255)
    };
    if let Err(cause) = std::fs::write(format!("{cgroup}/cgroup.procs"), "0") {
        fail("cannot join the job's cgroup", cause);
    }
    // Returns only when it fails.
    fail("cannot start the jail", std::process::Command::new(command).args(args).exec())
}
