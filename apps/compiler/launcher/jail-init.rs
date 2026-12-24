//! jail-init <uid> <command> [args...]
//!
//! PID 1 of the nsjail container. It starts as root with four capabilities, does the one thing that
//! needs them, gives all of them up, and only then starts the command. So nothing that ever handles
//! a job has a capability, and no container needs CAP_SYS_ADMIN (docs/adr/0002).
//!
//!   1. CHOWN: hands the cgroup /sys/fs/cgroup/jail to <uid>. Docker gives a container's cgroup to
//!      root and has no option for another owner. The command makes one cgroup per job below it.
//!   2. SETPCAP, SETGID, SETUID: empties the bounding set and becomes <uid>, with the same number as
//!      group and no other groups.
//!
//! Then it is an ordinary init: it reaps what a killed job leaves, passes SIGTERM and SIGINT on, and
//! ends with the command's status. Docker's own init cannot do that here: it would stay root without
//! CAP_KILL, which may not signal another user's process.

use std::fs;
use std::io::Error;
use std::os::unix::fs::chown;
use std::os::unix::process::CommandExt;
use std::process::{Command, exit};

/// Large enough for sigset_t of glibc and of the kernel.
type SignalSet = [u64; 16];
const SIGHUP: i32 = 1;
const SIGINT: i32 = 2;
const SIGTERM: i32 = 15;
const SIGCHLD: i32 = 17;
const SIG_BLOCK: i32 = 0;
const SIG_UNBLOCK: i32 = 1;
const PR_CAPBSET_READ: i32 = 23;
const PR_CAPBSET_DROP: i32 = 24;
const WNOHANG: i32 = 1;

unsafe extern "C" {
    fn prctl(option: i32, ...) -> i32;
    fn setgroups(size: usize, list: *const u32) -> i32;
    fn setresgid(real: u32, effective: u32, saved: u32) -> i32;
    fn setresuid(real: u32, effective: u32, saved: u32) -> i32;
    fn sigemptyset(set: *mut SignalSet) -> i32;
    fn sigaddset(set: *mut SignalSet, signal: i32) -> i32;
    fn sigprocmask(how: i32, set: *const SignalSet, old: *mut SignalSet) -> i32;
    fn sigwait(set: *const SignalSet, signal: *mut i32) -> i32;
    fn waitpid(pid: i32, status: *mut i32, options: i32) -> i32;
    fn kill(pid: i32, signal: i32) -> i32;
}

fn fail(what: &str, cause: Error) -> ! {
    eprintln!("jail-init: {what}: {cause}");
    exit(1)
}

fn check(what: &str, result: i32) {
    if result != 0 {
        fail(what, Error::last_os_error());
    }
}

const ROOT: &str = "/sys/fs/cgroup";

/// Only the directory and `cgroup.procs` change hands, as the kernel's rules for delegation say, so
/// the limits of the container itself stay out of the user's reach.
fn delegate_cgroup(uid: u32) {
    let write = |file: String, text: &str| {
        if let Err(cause) = fs::write(&file, text) {
            fail(&format!("cannot write {file} (the container needs writable-cgroups=true)"), cause);
        }
    };
    let make = |directory: String| {
        // It is there already when the container restarted in the same cgroup.
        if let Err(cause) = fs::create_dir(&directory)
            && cause.kind() != std::io::ErrorKind::AlreadyExists
        {
            fail(&format!("cannot create {directory} (the container needs writable-cgroups=true)"), cause);
        }
    };
    make(format!("{ROOT}/jail"));
    make(format!("{ROOT}/jail/host"));
    // A cgroup that shares out controllers may hold no process itself, so this one moves first.
    write(format!("{ROOT}/jail/host/cgroup.procs"), "0");
    write(format!("{ROOT}/cgroup.subtree_control"), "+memory +pids");
    write(format!("{ROOT}/jail/cgroup.subtree_control"), "+memory +pids");
    for file in ["", "/cgroup.procs"] {
        let path = format!("{ROOT}/jail{file}");
        if let Err(cause) = chown(&path, Some(uid), Some(uid)) {
            fail(&format!("cannot hand over {path}"), cause);
        }
    }
}

/// Leaving uid 0 empties the permitted, effective and ambient sets.
fn become_user(uid: u32) {
    for capability in 0..64 {
        // SAFETY: both options take plain numbers.
        unsafe {
            if prctl(PR_CAPBSET_READ, capability, 0, 0, 0) == 1 {
                check("cannot empty the bounding set", prctl(PR_CAPBSET_DROP, capability, 0, 0, 0));
            }
        }
    }
    // SAFETY: an empty list is never read.
    unsafe {
        check("setgroups", setgroups(0, std::ptr::null()));
        check("setresgid", setresgid(uid, uid, uid));
        check("setresuid", setresuid(uid, uid, uid));
    }
}

fn main() {
    let mut args = std::env::args().skip(1);
    let uid = args.next().and_then(|v| v.parse::<u32>().ok()).filter(|&uid| uid != 0);
    let (Some(uid), Some(command)) = (uid, args.next()) else {
        eprintln!("jail-init: usage: jail-init <uid> <command> [args...]");
        exit(64)
    };
    delegate_cgroup(uid);
    become_user(uid);

    let mut signals: SignalSet = [0; 16];
    // SAFETY: the set is large enough and lives as long as the process.
    unsafe {
        sigemptyset(&mut signals);
        for signal in [SIGHUP, SIGINT, SIGTERM, SIGCHLD] {
            sigaddset(&mut signals, signal);
        }
        check("sigprocmask", sigprocmask(SIG_BLOCK, &signals, std::ptr::null_mut()));
    }
    let mut start = Command::new(&command);
    start.args(args);
    // SAFETY: sigprocmask may be called between fork and exec.
    unsafe {
        start.pre_exec(move || match sigprocmask(SIG_UNBLOCK, &signals, std::ptr::null_mut()) {
            0 => Ok(()),
            _ => Err(Error::last_os_error()),
        });
    }
    let main = match start.spawn() {
        Ok(child) => child.id() as i32,
        Err(cause) => fail(&format!("cannot start {command}"), cause),
    };

    loop {
        let mut signal = 0;
        // SAFETY: plain system calls on local variables.
        unsafe {
            sigwait(&signals, &mut signal);
            if signal != SIGCHLD {
                kill(main, signal);
                continue;
            }
            let mut status = 0;
            loop {
                let pid = waitpid(-1, &mut status, WNOHANG);
                if pid <= 0 {
                    break;
                }
                if pid == main {
                    let killed_by = status & 0x7f;
                    exit(if killed_by == 0 { (status >> 8) & 0xff } else { 128 + killed_by });
                }
            }
        }
    }
}
